// Browser player. It runs the same simulation modules as the headless CLI and only
// adds drawing and keyboard input. Floats appear here for drawing, never in the simulation.
import type { Place, Sounds } from './audio.ts';
import type { View3 } from './view3.ts';
import { useScript } from '../src/api.ts';
import { evalTick, parseExpects } from '../src/expect.ts';
import type { Expect } from '../src/expect.ts';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsOf } from '../src/physics.ts';
import type { Mods } from '../src/run.ts';
import { kept, paintOf, parseScene, take } from '../src/scene.ts';
import { frameOf, hash, labelText, parseInput, step, tileRows } from '../src/sim.ts';
import { boundsOf, cornersOf, /*crop*/cropsOf, /*/crop*/fit, inOrder, maps, middleOf, num, placed, placeOf, rectOf, wordsOf } from '../src/view2.ts';
import type { Bounds, View2, Words } from '../src/view2.ts';
/*sign*/import { spots } from '../src/sign.ts';/*/sign*/
import type { InputScript } from '../src/sim.ts';
import type { World } from '../src/world.ts';
/*net*/import { ACTIONS } from '../src/sim.ts';
import { hides } from '../src/view2.ts';/*/net*/
/*letters*/import { listen, meant } from '../src/letters.ts';/*/letters*/
/*play*/import { asked as asksFor } from '../src/letters.ts';
import { physicsHash } from '../src/physics.ts';
import { serialize } from '../src/scene.ts';
import { registry } from '../src/world.ts';/*/play*/

const KEYS: Record<string, string> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  a: 'left', d: 'right', w: 'up', s: 'down', z: 'a', ' ': 'a', x: 'b', b: 'b', Enter: 'enter',
};
// A key's own name as a game asks for it (src/sim.ts KEY_NAMES), held together with its action.
const NAMED: Record<string, string> = { ' ': 'space', Escape: 'escape', Tab: 'tab', Shift: 'shift', Backspace: 'backspace', Delete: 'delete', '-': 'minus', '_': 'minus', '+': 'plus', '=': 'plus', ',': 'comma', '.': 'period', '/': 'slash' };
const named = (key: string): string | undefined => NAMED[key] ?? (/^[c-z0-9]$/.test(key) ? key : undefined);
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const canvas = $('view') as HTMLCanvasElement;
let g = canvas.getContext('2d')!;
const canvas3 = $('view3d') as HTMLCanvasElement;
// The 3D renderer, asked for on first use so 2D scenes never touch the GPU. WebGPU is
// preferred and WebGL2 is the fallback; ?renderer=webgl2 or ?renderer=webgpu picks one.
// Starting WebGPU takes a moment, so the 2D view shows until the renderer is there.
// The renderers and the glTF reader are parts: fetched when a scene first needs one, and
// left out of a built game that never does (src/build.ts decides). One that is asked for
// and is not there is an error a check will see.
const part = <T>(module: Promise<T>): Promise<T | null> => module.catch((e) => {
  console.error(`engine part missing from this build: ${(e as Error).message}`);
  return null;
});
// The 3D view (renderers, model reader, mesh files) is a part: fetched when a scene first has an eye.
let view3: View3 | null | undefined;
let view3Asked = false;
const wantView3 = (): void => {
  if (view3Asked) return;
  view3Asked = true;
  loading.push(part(import('./view3.ts')).then(async (m) => { view3 = await m?.makeView3(canvas3, GAME, loading, part); }));
};

// Assets still on their way. A picture taken for a check waits for these, so it never
// shows the fallback box of a mesh or image that simply had not arrived yet.
const loading: Promise<unknown>[] = [];
let world: World, expects: Expect[], script: InputScript;
// Set when the page was opened with ?net: a network session runs the ticks.
let net: import('./netplay.ts').Net | null = null;
let log: string[] = [];
// The last tick of `log`: after a rewind it lies ahead, and a new press drops what follows.
let ahead = 0;
// The supervisor's panel, called after each draw; only `play` has it (see inspect.ts).
// Code between /*play*/ and /*/play*/ is `play`'s alone: `build` leaves it out of a built game.
/*play*/let panel: (() => void) | undefined;
// Its changes to values, made after each tick the page steps (see src/set.ts).
let changes: ((w: World) => void) | undefined;/*/play*/
// Keys held right now. Tracked here because world.pressed only changes on the next tick.
const held = new Set<string>();
// What each key that is down gave, by its place on the keyboard: it is let go as that, whatever Shift did meanwhile.
const downs = new Map<string, string[]>();
/*letters*/const askedFor = new Set<string>();/*/letters*/
// What the gamepads held when last asked.
let padWas: Record<string, boolean> = {};
// Everything is fetched relative to the page, so the same files work from the dev server
// and from a built folder under any path on a static host.
const GAME = new URL('game/', location.href);
// Image cache by path. An image that fails to load falls back to the colored box.
const images = new Map<string, HTMLImageElement>();
const image = (path: string): HTMLImageElement | null => {
  let im = images.get(path);
  if (!im) {
    const made = (im = new Image());
    loading.push(new Promise<void>((done) => { made.onload = made.onerror = () => done(); }));
    im.src = new URL(path, GAME).href;
    images.set(path, im);
  }
  return im.complete && im.naturalWidth > 0 ? im : null;
};
/*play*/// Pictures saved again, from a path not asked before: the browser gives one it has by its address, whatever the
// server says. The one before is drawn until the new one is there; of two on their way the later one counts.
const latest = new Map<string, HTMLImageElement>();
const renew = (names: Set<string>, base: URL): Promise<unknown> => {
  const came: Promise<void>[] = [];
  for (const path of images.keys()) if (names.has(new URL(path, GAME).href)) {
    const made = new Image();
    latest.set(path, made);
    came.push(new Promise((done) => { made.onload = made.onerror = () => { if (latest.get(path) === made) images.set(path, made); done(); }; }));
    made.src = new URL(path, base).href;
  }
  loading.push(...came);
  return Promise.all(came);
};/*/play*/
// ?paused starts stopped at tick 0, so a check can step to an exact tick itself.
const asked = new URLSearchParams(location.search);
let paused = asked.has('paused');
// Events already reacted to (sound, scene change).
let heard = 0, leaving = false, muted = false, beeps = 0;
/*play*/let taking = 0;/*/play*/ // pictures being taken (kiln.shot)
let audio: AudioContext | null = null;
// Samples and music, for a scene with a `sound` component: it then has no tones.
let sounds: Sounds | null | undefined, tuned = false;

/** A short tone per event; the pitch comes from the event name, so each kind sounds the same every time. */
const beep = (name: string/*mix*/, tick = 0, where?: () => Place | null/*/mix*/): void => {
  beeps++;
  if (muted || !audio || tuned) return void sounds?.play(name/*mix*/, tick, where/*/mix*/);
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const osc = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime;
  osc.type = 'triangle';
  osc.frequency.value = 330 * 2 ** ((h % 13) / 12);
  gain.gain.setValueAtTime(0.12, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.2);
};
let bounds: Bounds;

try {
  const cfg = await (await fetch('config.json')).json();
  // ?scene=NAME opens another scene from the same folder (live input only).
  const other = asked.get('scene');
  // Saves, globals and scenes left with `stay` (src/stay.ts): only a game with the part `stay` carries this.
  // The first scene starts from what was saved on disk; later ones from what is handed over, which has it too.
  /*stay*/const stay = await import('../src/stay.ts'), disk = `kiln ${GAME}`;
  let saved = '', store = stay.stored();
  try { saved = localStorage.getItem(disk) ?? ''; } catch { /* storage refused: nothing was saved */ }/*/stay*/
  // What the scene before this one handed over (see `keep`); a restart starts from it again.
  const handed = asked.get('keep')/*stay*/ ?? (saved || null)/*/stay*/;
  // One input across scenes (`scene NAME.kiln` lines split it, src/commands.ts segments): the part replayed
  // here (&seg=N), and what was recorded in the scenes before this one, carried over in sessionStorage.
  /*play*/const seg = Number(asked.get('seg') ?? -1), REC = `kiln rec ${GAME}`;
  let before = '', segd = false;
  try { if (!other) sessionStorage.removeItem(REC); before = sessionStorage.getItem(REC) ?? ''; } catch { /* storage refused */ }
  const segOf = (t: string | null): string | null => {
    if (t === null || !(segd = /^\s*scene\s/m.test(t))) return t;
    const parts = t.split(/^\s*scene\s+\S+\s*(?:#.*)?$/m);
    // A scene line before any input names the first scene (as the headless run reads it).
    if (!parts[0].replace(/#.*$/gm, '').trim()) parts.shift();
    return parts[Math.max(seg, 0)] ?? '';
  };/*/play*/
  if (other) Object.assign(cfg, { scene: other, input: false/*play*/ || seg >= 0/*/play*/ });
  const sceneRes = await fetch(new URL(cfg.scene, GAME));
  if (!sceneRes.ok) throw new Error(`E K001 cannot read scene '${cfg.scene}'`);
  let sceneText = await sceneRes.text();
  // The 3D view gets ready (its modules, the GPU) while the parts and the physics arrive.
  /*3d*/if (/^\s+eye(\s|$)/m.test(sceneText)) wantView3();/*/3d*/
  const replay: string | null = /*play*/segOf(/*/play*/cfg.input ? await (await fetch('input')).text() : null/*play*/)/*/play*/;
  // A reload (`play`) imports them again from another base.
  let mouse = false;
  // What the scripts say, for the 3D view to know what they move.
  /*paved*/let scriptText = '';/*/paved*/
  const found = async (text: string, base: URL/*play*/, played = true/*/play*/): Promise<[string, Parameters<typeof useScript>[0]][]> => {
    const out: [string, Parameters<typeof useScript>[0]][] = [];
    /*play*/if (played)/*/play*/ mouse = false;
    for (const m of text.matchAll(/^use\s+(\S+)\s*$/gm)) {
      // A built folder holds scripts as .js.
      const url = new URL(cfg.built ? m[1].replace(/\.ts$/, '.js') : m[1], base).href;
      // The pointer and the mouse button are input only for a game whose scripts read them.
      /*play*/if (played)/*/play*/ mouse ||= /\bpointer\b|['"`]mouse['"`]/.test(await (await fetch(url)).text());
      /*paved*/scriptText += `${await (await fetch(url)).text()}\n`;/*/paved*/
      out.push([m[1], await import(url)]);
    }
    return out;
  };
  // This is where scripts define their components; nothing waits in it.
  const used = (all: [string, Parameters<typeof useScript>[0]][]): Mods => {
    const mods: Mods = { pre: [], post: [] };
    for (const [name, m] of all) {
      const why = useScript(m, mods);
      if (why) throw new Error(`E K134 script '${name}': ${why}`);
    }
    return mods;
  };
  const scripts = async (text: string, base: URL): Promise<Mods> => used(await found(text, base));
  // A built game that does not use navigation was built without it, and without the line that asks for it (the
  // marks). A shared game runs on the whole engine, where `cfg` says what it does without (web/shareframe.ts).
  /*nav*/if (cfg.nav !== false) await import('../src/nav.ts');/*/nav*/
  /*parent*/if (cfg.parent !== false) await import('../src/kin.ts');/*/parent*/
  // Crossfades between a model's clips: only a build with the part `pose` keeps this line.
  /*pose*/await import('../src/pose.ts');/*/pose*/
  // Nor does one without `timer`, `when` or `reset:` carry those.
  /*rules*/if (cfg.rules !== false) await import('../src/rules.ts');/*/rules*/
  /*clips*/if (cfg.clips !== false) await import('../src/clips.ts');/*/clips*/
  // Nor does one without `car` or `race` carry driving.
  /*car*/if (cfg.car !== false) await import('../src/car.ts');/*/car*/
  // Rays (`w.ray`): only a build with the part `ray` keeps this line.
  /*ray*/await import('../src/ray.ts');/*/ray*/
  if (cfg.round !== false) await import('../src/round.ts');
  // Boxes a rot or quat turns that something meets as turned, in a game with nothing round and no polygon (round.ts brings it).
  /*turned*/else if (cfg.turnbox) await import('../src/turnbox.ts');/*/turned*/
  // Grids, wrapped text, focus, sliders, fields and the looks of controls (src/ui.ts): only a build with the part `ui` keeps these lines.
  /*ui*/const ui = await import('../src/ui.ts');/*/ui*/
  // Tabs, lists, pop-ups, trees, tweens, nine-slice images and rich text (src/widgets.ts): the part `widgets`.
  /*widgets*/const wd = await import('../src/widgets.ts');/*/widgets*/
  // The 2D view drawn in one style (src/art.ts): the part `art`, for a scene with an `art`.
  /*art*/const ar = await import('../src/art.ts');
  let art: ReturnType<typeof ar.artOf> = null;/*/art*/
  // Shaders the game writes (the part `shaders`): the files, and the 2D view's side; web/view3.ts has the 3D view's.
  /*shaders*/const shaders = await import('./shaderfiles.ts');
  // (Shown once the game runs: words there before that say it did not start.)
  shaders.start(GAME, loading, function show(text) { if ('kiln' in window) $('error').textContent = text; else setTimeout(show, 50, text); });
  const fx = (await import('./shader2.ts')).makeShader2();/*/shaders*/
  // Particles are a part too, wanted from the first tick on.
  const dots = cfg.particles === false ? null : await part(import('./particles.ts').then((m) => m.makeParticles()));
  // Gamepads in full (src/pad.ts): only a build with the part `pad` keeps this, and a scene with a `pad` uses it.
  /*pad*/
  const gp = (await import('../src/pad.ts')).makePad({
    world: () => world, press: (k, d) => press(k, d), put: (l) => put(l), wake: () => wake(),
    turn: (k) => (canvas3.hidden ? k : view3!.key(k)), stick: (x, y, ms) => void (view3 && !canvas3.hidden && view3.stick(x, y, ms)),
  });
  /*/pad*/
  // The scripts' components come after every part's, as headless (src/run.ts imports the parts before a
  // script loads): a state is written out, and hashed, in the order components were defined.
  let mods = await scripts(sceneText, GAME);
  // The backend once the scripts are in, so the scene parses and says which (as the reload below asks). A built scene
  // with rigid bodies names it on its world line, as `build` chose it (src/build.ts `stamp`), so a built page never
  // chooses on its own: before, it could choose otherwise than the build had, and stopped with K130.
  await loadBackend(physicsOf(sceneText), cfg.scene, sceneText);

  /*arm*/let aimed = '';/*/arm*/
  /*play*/// Another code's world at its start, beside the one that plays (a reload holds two together).
  const fresh = (text: string, m: Mods): World => {
    const w = parseScene(/*stay*/stay.back(/*/stay*/text/*stay*/, cfg.scene, handed ?? '')/*/stay*/, cfg.scene).world;
    /*stay*/stay.arrive(w, handed ?? '');/*/stay*/
    if (handed) take(w, handed);
    w.pre = m.pre;
    w.post = m.post;
    return w;
  };
  // While a reload runs on to the tick the game was at, no tick is played and a key waits.
  // Until the new code is there nothing is drawn either: a slow 3D view would hold its loading back.
  let catching = false, fetching = false, goal = 0;
  // What was pressed and pointed at meanwhile, in its order. It goes in from the next tick on, one press a tick with
  // the pointer where it was at that press: a tick has one pointer, so two clicks in one would both be at the second.
  const missed: { move: boolean; f: () => void }[] = [];
  let giving = false;
  const late = (f: () => void, move = false): boolean => {
    if (giving || (!catching && !missed.length)) return false;
    // Of moves with no press between them only the last counts.
    if (move && missed.at(-1)?.move) missed.pop();
    missed.push({ move, f });
    return true;
  };
  const give = (): void => {
    giving = true;
    for (let m; (m = missed.shift());) { m.f(); if (!m.move) break; }
    giving = false;
  };/*/play*/
  const reset = (): void => {
    if (world) freeLink(world);
    const s = parseScene(/*stay*/stay.back(/*/stay*/sceneText/*stay*/, cfg.scene, handed ?? '')/*/stay*/, cfg.scene);
    world = s.world;
    /*letters*/listen(world, askedFor);/*/letters*/
    /*stay*/stay.arrive(world, handed ?? '');
    store = stay.stored(handed ?? '');/*/stay*/
    if (handed) take(world, handed);
    world.pre = mods.pre;
    world.post = mods.post;
    expects = parseExpects(s.expects, world, cfg.scene);
    script = replay === null ? new Map() : parseInput(replay, 'input');
    log = [];
    ahead = 0;
    held.clear();
    /*arm*/aimed = 'walk 0 0';/*/arm*/
    tuned = world.query('sound').length > 0;
    padWas = {};
    /*pad*/gp.clear();/*/pad*/
    heard = 0;
    bounds = boundsOf(world);
    /*art*/ar.begin(world);/*/art*/
    evalTick(world, expects);
    /*play*/changes?.(world);/*/play*/
    dots?.reset();
    dots?.update(world);
  };

  const tick = (): void => {
    /*play*/if (missed.length) give();/*/play*/
    if (!net) step(world, script);
    else if (!net.step()) return;
    // A rollback takes events back.
    else heard = Math.min(heard, world.events.length);
    evalTick(world, expects);
    // A network game is the same on both sides: nobody changes it from one.
    /*play*/if (!net) changes?.(world);/*/play*/
    dots?.update(world);
    /*stay*/if (stay.write(world, heard, store)) try { localStorage.setItem(disk, stay.saves(store)); } catch { /* storage refused */ }/*/stay*/
    for (; heard < world.events.length; heard++) {
      const ev = world.events[heard];
      // A sample heard from where its entity is (`mix`, web/audio.ts) asks where the event's entity is.
      beep(ev.name/*mix*/, ev.tick, () => sounds?.place(world, ev.a, bounds) ?? sounds?.place(world, ev.b, bounds) ?? null/*/mix*/);
      /*pad*/gp.rumble(ev.name);/*/pad*/
      // A trigger with load:FILE asks for the next scene; give the player a moment to see why.
      if (ev.name === 'load' && !leaving) {
        leaving = true;
        // Taken now, at the tick the scene ends, as the headless run does; the game goes on a moment longer.
        /*play*/try { sessionStorage.setItem(REC, before + log.filter((l) => parseInt(l) < world.tick).map((l) => `${l}\n`).join('') + `scene ${ev.a}\n`); } catch { /* storage refused */ }
        const on = !segd ? '' : `&seg=${Math.max(seg, 0) + 1}`;/*/play*/
        const k = kept(world)/*stay*/ + stay.more(world, cfg.scene, handed ?? '', store)/*/stay*/;
        // With `mix` (web/audio.ts) the music fades out meanwhile, and the next scene goes on with the same track where it was.
        /*mix*/sounds?.leave(0.5);/*/mix*/
        const go = (): void => {
          // A picture being taken (`look` at the tick a scene ends, on a slow machine) is let finish: leaving would end it.
          /*play*/if (taking) return void setTimeout(go, 50);/*/play*/
          /*mix*/const m = sounds?.music();/*/mix*/
          location.search = `?scene=${encodeURIComponent(ev.a)}${k && `&keep=${encodeURIComponent(k)}`}`/*play*/ + on/*/play*//*mix*/ + (m ? `&music=${encodeURIComponent(m.file)}&at=${m.at.toFixed(2)}` : '')/*/mix*/;
        };
        // Who pressed a button knows why.
        setTimeout(go, world.has(world.ids.get(ev.b)!, 'button') ? 100 : 600);
      }
    }
  };

  // Browsers only allow sound after a key or click, so that is when it starts.
  const wake = (): void => {
    // A finger's press may not count for a browser until it is lifted: asked again then.
    if (audio) return void (audio.state === 'suspended' && !document.hidden && audio.resume());
    audio = new AudioContext();
    const id = world.query('sound')[0];
    /*mix*/const tune = asked.get('music') ? { file: asked.get('music')!, at: Number(asked.get('at')) || 0 } : null;/*/mix*/
    if (id !== undefined) loading.push(part(import('./audio.ts')).then((m) => { sounds = m?.makeSounds(audio!, GAME, world.get(id, 'sound')!/*mix*/, tune/*/mix*/); return sounds?.ready; }));
    // A game with music of the engine's own has a button that turns the sound off, and is silent in a hidden tab.
    /*synth*/if (id !== undefined) void loading.at(-1)!.then(() => part(import('./synth.ts'))).then((m) => m?.hush(audio!, $('stage'), () => (sounds?.mute((muted = !muted)), muted)));/*/synth*/
  };

  // Over the 3D view an arrow goes by it (up: away from the camera), and is let go as what it
  // was pressed as, though the view swung meanwhile. The log holds what the world was given.
  const turned = new Map<string, string>();
  // New input after a rewind: what the log held from this tick on is dropped.
  const cut = (): void => {
    if (ahead > world.tick) {
      log = log.filter((l) => parseInt(l) < world.tick);
      for (const t of script.keys()) if (t >= world.tick) script.delete(t);
    }
    ahead = world.tick;
  };
  const press = (key: string, down: boolean): void => {
    /*play*/if (late(() => press(key, down))) return;/*/play*/
    // A tap on a button (tap:NAME) is not held: every one counts.
    const tap = key[3] === ':', action = turned.get(key) ?? (down && !canvas3.hidden ? view3!.key(key) : key);
    if (!down) turned.delete(key);
    if (replay !== null || (!tap && held.has(action) === down)) return;
    /*net*/
    // In a network game a tap goes with the next tick, and so does a key a button asks for (of keys only the actions are sent).
    if (net && tap) return net.tap(action.slice(4));
    if (net && down && !ACTIONS.includes(action)) for (const id of world.query('button')) if (world.get(id, 'button')!.key === action && !hides(world, id, view.me)) net.tap(world.names[id]!);
    /*/net*/
    if (down) turned.set(key, action);
    cut();
    // Let go in the same tick it went down (a click, a quick tap): it is held for that tick and
    // let go at the next, so the game sees it.
    const at = !tap && !down && script.get(world.tick)?.some(([a, d]) => a === action && d) ? world.tick + 1 : world.tick;
    if (tap) log.push(`${at} ${action.slice(4)} tap`);
    else {
      if (down) held.add(action);
      else held.delete(action);
      log.push(`${at} ${action} ${down ? 'down' : 'up'}`);
    }
    if (!script.has(at)) script.set(at, []);
    script.get(at)!.push([action, down]);
    /*arm*/aim();/*/arm*/
  };
  /*arm*/
  // Over a 3D view turned off a quarter the arrow keys held walk by it (web/view3.ts `walk`, the part `arm`):
  // the way is recorded as `TICK walk X Z` when it changes, by a key or by the view swinging, and replays as played.
  const aim = (): void => {
    const line = replay === null && !canvas3.hidden ? view3?.walk?.((k) => turned.has(k)) : undefined;
    if (!line || line === aimed) return;
    aimed = line;
    cut();
    // A second way in the same tick comes after the first, here and in a replay: the last one walks.
    const t = world.tick;
    log.push(`${t} ${line}`);
    script.set(t, [...(script.get(t) ?? []), ...parseInput(`${t} ${line}`).get(t)!]);
  };
  /*/arm*/

  // A frame drawn part of the way to the next tick (`share`) shows things that far from where
  // they were the tick before, as the 3D view does (its `ease`, which this agrees with). By id:
  // x, y in units and the turn about z in degrees, at the tick before the last one drawn (`a`),
  // and at that one (`b`). What is new, a world other than the one drawn, time
  // gone back, and a move further in a tick than the thing's size and a unit are drawn as they are.
  const past = new Map<number, { n: number; a: number[]; b: number[] }>();
  let shots = 0, span = 1, share = 1, seenTick = 0, seenWorld: World | undefined;
  const place = (id: number): number[] => {
    const d = placeOf(world, id);
    // What is pinned to the screen is where its pin says.
    if (world !== seenWorld || world.has(id, 'pin')) return d;
    let e = past.get(id);
    if (!e) past.set(id, (e = { n: shots, a: d, b: d }));
    if (e.n !== shots) { e.a = e.n === shots - 1 ? e.b : d; e.n = shots; }
    const a = e.a;
    e.b = d.slice();
    const near = (i: number, side: string): boolean => Math.abs(d[i] - a[i]) <= span * (1 + num(world, id, 'box', side));
    if (share < 1 && near(0, 'w') && near(1, 'h')) {
      for (let i = 0; i < 2; i++) d[i] = a[i] + (d[i] - a[i]) * share;
      // A turn goes the short way round.
      d[2] = a[2] + ((((d[2] - a[2]) % 360) + 540) % 360 - 180) * share;
    }
    return d;
  };
  /** Where an entity is on the screen as drawn: left, top, width, height, the pixels of one of its units, its turn in degrees. */
  const rect = (id: number): number[] => rectOf(world, id, view);
  // The 2D view as last drawn (src/view2.ts, which has the rules of what goes where).
  let view = { scale: 1, place } as View2;

  // Where the pointer is over the canvas and whether it is down: a control's look (part `hover`). 0, 1 over it, 2 held
  // down: by the pointer, by its key, or by enter with the focus.
  /*hover*/let hx = -1, hy = -1, hd = 0;
  const stateOf = (id: number, [x, y, w, h]: number[]): number => {
    const on = w > 0 && hx >= x && hx < x + w && hy >= y && hy < y + h, k = world.get(id, 'button')?.key as string;
    return (on && hd) || (k && world.pressed.has(k)) || (world.has(id, 'focus') && world.pressed.has('enter')) ? 2 : +on;
  };/*/hover*/

  // Gamepads in the standard layout: the d-pad or the left stick past half way, button 0 is a
  // and button 1 is b. Asked once a frame; only a change is passed on, as a key would be.
  // The right stick turns a 3D view for the `ms` the frame took, as a pointer drag does.
  /*pad*/
  // A pad's analog line (src/pad.ts says when): one a tick for each player, as the pointer's.
  const put = (line: string): void => {
    if (replay !== null) return;
    cut();
    const t = world.tick, [e] = parseInput(`${t} ${line}`).get(t)!, me = e[0].split(',')[0] + ',', head = `${t} ${line.split(' ')[0]} `;
    log = log.filter((l) => !l.startsWith(head));
    log.push(`${t} ${line}`);
    script.set(t, [...(script.get(t) ?? []).filter((s) => !s[0].startsWith(me)), e]);
  };
  /*/pad*/
  const pads = (ms = 0): void => {
    /*play*/if (catching) return;/*/play*/
    /*arm*/aim();/*/arm*/
    /*pad*/if (world.query('pad').length) return gp.frame(ms);/*/pad*/
    const now: Record<string, boolean> = {};
    for (const p of navigator.getGamepads?.() ?? []) {
      if (!p) continue;
      if (view3 && !canvas3.hidden) view3.stick(p.axes[2] ?? 0, p.axes[3] ?? 0, ms);
      const b = (i: number): boolean => !!p.buttons[i]?.pressed, [x, y] = p.axes;
      now.left ||= b(14) || x < -0.5;
      now.right ||= b(15) || x > 0.5;
      now.up ||= b(12) || y < -0.5;
      now.down ||= b(13) || y > 0.5;
      now.a ||= b(0);
      now.b ||= b(1);
      now.enter ||= b(9);
    }
    for (const k of ['left', 'right', 'up', 'down', 'a', 'b', 'enter']) {
      if (!now[k] === !padWas[k]) continue;
      if ((padWas[k] = !!now[k])) wake();
      press(k, padWas[k]);
    }
  };

  // How a 2D scene is drawn that says nothing of its look (no `art`; docs/LOOK-DEFAULT-2026-12-23.ko.md). What is painted here is painted once, on a
  // canvas of its own by its `key`, and laid down again each frame: `paint` paints it where it is (x, y, w, h), up to `m` beyond. Too large a one is painted each time.
  const made = new Map<string, HTMLCanvasElement>();
  let floor = '', under = '', room = 0;
  const lay = (key: string, x: number, y: number, w: number, h: number, m: number, paint: () => void): string | void => {
    // Laid on whole pixels of the screen, so that it is copied and not made anew from its neighbours. What fills its place to the edge (m 0) begins and ends on
    // them, and what touches goes on touching; another is painted for each quarter of a pixel it can be off them (px, py).
    const d = window.devicePixelRatio || 1, q = m ? 4 : 1, at = (v: number): number => Math.round((v - m) * d * q) / q, left = Math.floor(at(x)), top = Math.floor(at(y)), px = at(x) - left, py = at(y) - top;
    const wide = m ? Math.ceil((w + 2 * m) * d) + 1 : at(x + w) - left, high = m ? Math.ceil((h + 2 * m) * d) + 1 : at(y + h) - top, to = g;
    if (wide < 1 || high < 1) return;
    if (wide * high > 9e6) return g.save(), paint(), g.restore();
    let c = made.get(key += ` ${wide} ${high} ${px} ${py} ${d}`);
    if (!c) {
      c = document.createElement('canvas');
      c.width = wide;
      c.height = high;
      // One without holes is copied faster when it says so.
      g = c.getContext('2d', { alpha: m > 0 })!;
      g.setTransform(d, 0, 0, d, (m - x) * d + px, (m - y) * d + py);
      g.fillStyle = to.fillStyle;
      paint();
      g = to;
      // No more than some screens of them are kept.
      if ((room += wide * high) > 3e7) { made.clear(); room = wide * high; }
      made.set(key, c);
    }
    g.drawImage(c, left / d, top / d, wide / d, high / d);
    return key;
  };
  /** What is behind a 2D scene: dark, a little lighter above than below. */
  const back = (): void => {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    lay('', 0, 0, cw, ch, 0, () => {
      const s = g.createLinearGradient(0, 0, 0, ch);
      s.addColorStop(0, '#252e42');
      s.addColorStop(1, '#151820');
      g.fillStyle = s;
      g.fillRect(0, 0, cw + 1, ch + 1);
    });
  };
  // From the top of a box to its bottom: light on its upper edge and shade on its lower, `t` deep; the colour the scene gave it between them.
  const sheen = (x: number, y: number, w: number, h: number, t: number, a = '7', b = '6'): void => {
    const s = g.createLinearGradient(0, y, 0, y + h);
    [`#fff${a}`, '#fff0', '#0000', `#000${b}`].forEach((c, i) => s.addColorStop([0, t, 1 - t, 1][i], c));
    g.fillStyle = s;
    g.fillRect(x, y, w + 1, h + 1);
  };
  /** A box or a `ball` in the fill style that is set, `u` pixels a unit: a thing has a shadow and round corners, a wall straight ones, a wide dull floor smaller than the view its cells. */
  const box = (x: number, y: number, w: number, h: number, u: number, wall: boolean, ball?: boolean): void => {
    const c = g.fillStyle as string, nx = w / u, ny = h / u, whole = (n: number): boolean => n > 7.9 && Math.abs(n - Math.round(n)) < 0.01, big = Math.max(nx, ny) > 8;
    // A box in the colour said to be behind everything (`sky`'s own, until 2026-12-23 the page's) is there to hide what goes under it: it still does.
    if (c === '#14161a') return void lay(`${x} ${y} ${canvas.clientHeight}`, x, y, w, h, 0, back);
    if (c[0] !== '#' || Math.min(w, h) < 3) return ball ? (g.beginPath(), g.roundRect(x, y, w, h, Math.min(w, h) / 2), g.fill()) : g.fillRect(x, y, w, h);
    // How light it is, and that it is no bright hue.
    let most = 0;
    const dull = (): boolean => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); most = Math.max(...v); return most - Math.min(...v) < 90; };
    const board = big && !wall && whole(nx) && whole(ny) && u >= 12 && (w < canvas.clientWidth || h < canvas.clientHeight) && dull(), soft = !wall && (!big || board), m = soft ? u * 0.3 : ball ? 1 : 0;
    lay(c + wall + ball + u, x, y, w, h, m, () => {
      g.beginPath();
      // (A pixel more where it is cut there anyway.)
      m ? g.roundRect(x, y, w, h, ball ? Math.min(w, h) / 2 : soft ? Math.min(u * 0.35, Math.min(w, h) * 0.3) : 0) : g.rect(x, y, w + 1, h + 1);
      if (soft) {
        const d = window.devicePixelRatio || 1;
        g.shadowColor = '#0005';
        g.shadowBlur = u * 0.24 * d;
        g.shadowOffsetY = u * 0.09 * d;
      }
      g.fill();
      g.shadowColor = '#0000';
      g.clip();
      if (board) {
        g.fillStyle = most > 128 ? '#0001' : '#ffffff0d';
        for (let r = 0; r < ny - 0.5; r++) for (let i = r % 2; i < nx - 0.5; i += 2) g.fillRect(x + i * u, y + r * u, u, u);
      }
      big && !wall ? sheen(x, y, w, h, 0.5, board ? '0' : '1', '2') : sheen(x, y, w, h, Math.min(0.3, u * 0.09 / h));
      // A ball shines.
      if (ball) { g.fillStyle = '#fff9'; g.beginPath(); g.arc(x + w * 0.35, y + h * 0.27, Math.min(w, h) * 0.08, 0, 7); g.fill(); }
    });
  };

  // `edge`: with a dark edge and the shade that is set, one line of it round the letters.
  const write = (s: string, q: Words, edge = false): void => {
    g.font = `600 ${q.px}px ui-monospace, Consolas, monospace`;
    g.textAlign = q.align;
    g.textBaseline = q.base;
    if (edge) { g.strokeStyle = '#14161ab0'; g.lineJoin = 'round'; g.lineWidth = q.px * 0.5; g.strokeText(s, q.x, q.y); }
    g.fillText(s, q.x, q.y);
  };
  // `along`: for a frame between ticks, the share of a tick gone by since the last one (see
  // `place`). Left out, the picture is of the tick as it is: what seek, runTo and shot show.
  // `keep` (the frame loop): a 3D picture that would come out as the one on the page is not drawn again.
  const draw = (along?: number, keep?: boolean): void => {
    const eyeId = world.query('eye', 'pos')[0];
    if (eyeId !== undefined) wantView3();
    const use3 = eyeId !== undefined && !!view3;
    // Over a 3D view the 2D canvas is the screen's own layer: pinned boxes, buttons and labels.
    const hud = use3 && world.query('pin').length > 0;
    canvas3.hidden = !use3;
    canvas.hidden = use3 && !hud;
    canvas.style.zIndex = hud ? '1' : '';
    /*paved*/if (view3?.still) view3.still.moves ??= ar.movers(scriptText);/*/paved*/
    /*sign*/if (view3?.pics) view3.pics.of ??= image/*net*/, view3.pics.me = net?.me()/*/net*/;/*/sign*/
    if (use3) view3!.draw(world, eyeId, along, keep, dots?.boxes(world));
    if (use3 && !hud) return;
    // A tick has gone by: what was this tick's is the tick before's, and what was not drawn then
    // is forgotten. After several ticks in one frame the way is taken in even steps.
    const gone = world === seenWorld ? world.tick - seenTick : -1;
    if (gone < 0) past.clear();
    if (gone) {
      for (const [id, e] of past) if (e.n !== shots) past.delete(id);
      shots++;
      span = Math.max(gone, 1);
      seenWorld = world;
      seenTick = world.tick;
    }
    share = along !== undefined && along < 1 ? (span - 1 + along) / span : 1;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    /*ui*/const L = ui.layout(world);/*/ui*/
    const wide = Math.round(cw * dpr), high = Math.round(ch * dpr);
    if (canvas.width !== wide || canvas.height !== high) {
      canvas.width = wide;
      canvas.height = high;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (hud) g.clearRect(0, 0, cw, ch);
    // The level's tiles go over a far layer (a sprite with parallax below 100) and under everything else.
    let tiles = (): void => {};
    // What is lowest and as it was a frame ago (what is behind all, the boards, the walls, a map) is kept as one picture of the whole view.
    let low: [string, () => void][] | undefined;
    const lift = (): void => {
      const all = low, key = `${all?.map((e) => e[0]).join('|')}`, paint = (): void => { back(); for (const e of all!) e[1](); };
      low = undefined;
      if (!all) return;
      // (One is kept: the one before goes when another is made.)
      const now = key === floor ? lay(key, 0, 0, cw, ch, 0, paint) : paint();
      if (now && now !== under) { if (made.delete(under)) room -= canvas.width * canvas.height; under = now; }
      floor = key;
    };
    /*art*/art = ar.artOf(world, share - 1);/*/art*/
    if (!hud) {
    view = fit(world, bounds, cw, ch, place);
    const { scale, ox, oy } = view;
    low = [];
    /*art*/if (art) lift();/*/art*/
    /*art*/if (art) ar.back(g, art, cw, ch, view.px, view.py, world, image, scale, ox, oy);/*/art*/
    tiles = () => { for (const m of maps(world)) {
      const t = world.get(m, 'tiles')!, [mx, my] = placeOf(world, m);
      const size = ((t.size as number) / ONE) * scale;
      const paint = paintOf(t.paint as string), lines = tileRows(t), wall = (r: number, c: number): boolean => !!lines[r]?.[c] && (t.solid as string).includes(lines[r][c]), left = mx * scale + ox, top = my * scale + oy;
      const paintMap = (): void => {
      /*art*/const rows = art && tileRows(t), solid = (r: number, c: number): boolean => !!rows?.[r]?.[c] && (t.solid as string).includes(rows[r][c]);/*/art*/
      lines.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
          // A painted character has its own color or image; that goes for '.' too, otherwise empty.
          const how = paint.get(row[c]), im = how?.[1] ? image(how[1]) : null;
          if (row[c] === '.' && !how) continue;
          const x = left + c * size, y = top + r * size;
          g.fillStyle = how?.[0] || ((t.solid as string).includes(row[c]) ? '#404858' : '#59616e');
          /*art*/if (art && !im) {
            if (solid(r, c)) ar.ground(g, art, x, y, size, size, size, how?.[0] || art.land, r, c, solid(r - 1, c), solid(r + 1, c), solid(r, c - 1), solid(r, c + 1), art.grass && !how?.[0]);
            else ar.floor(g, art, x, y, size, how?.[0] || '', r, c);
            continue;
          }/*/art*/
          // Overdraw by a fraction of a pixel so neighbouring cells leave no seams.
          if (im) g.drawImage(im, x, y, size + 0.5, size + 0.5);
          else {
            g.fillRect(x, y, size + 0.5, size + 0.5);
            // A wall of no colour of its own has light on a cell with none above it and shade on one with none below.
            if (!how?.[0] && wall(r, c)) for (const k of [-1, 1]) if (!wall(r + k, c)) { g.fillStyle = k < 0 ? '#fff3' : '#0005'; g.fillRect(x, y + (k < 0 ? 0 : size * 0.88), size + 0.5, size * 0.12); }
          }
        }
      });
      };
      // A map is painted once too, and again when a picture of it has come.
      const key = `${t.rows} ${t.solid} ${t.paint} ${[...paint.values()].map((p) => p[1] && !!image(p[1]))}`;
      const one = (): void => { /*parallax*/g.globalAlpha = 1; /*/parallax*//*art*/if (art) paintMap(); else /*/art*/lay(key, left, top, Math.max(...lines.map((l) => l.length)) * size, lines.length * size, 1, paintMap); };
      if (low) low.push([key + [left, top, size], one]); else one();
    } };
    } else view = { ...view, cw, ch, hud };
    /*ui*/view.cells = L;/*/ui*/
    /*sign*/view.spots = spots(world, cw, ch, (id) => { if (hud) return view3!.spot!(id); const [x, y] = place(id); return [(x + num(world, id, 'box', 'w') / 2) * view.scale + view.ox - cw / 2, (y + num(world, id, 'box', 'h') / 2) * view.scale + view.oy - ch / 2, 1]; });/*/sign*/
    /*net*/view.me = net?.me();/*/net*/
    // Pinned entities are the screen's own layer, over the world; over a 3D world, they alone.
    /*crop*/const crops = hud ? [] : cropsOf(world, rect);/*/crop*/
    // Not in a scene with a shader of its own, which is given the things as they are said and what is under them.
    const plain = true/*shaders*/ && !(world.query('shader').length && fx.works())/*/shaders*//*art*/ && !art/*/art*/;
    if (!plain) lift();
    // More than forty of one size are the cells of a board: the lines between them are to be seen, so these stay as they were said.
    const all = world.query('box'), same = new Map<string, number>();
    if (all.length > 40) for (const id of all) if (!world.has(id, 'vel')) { const [, , w, h] = rect(id), k = `${w} ${h}`; same.set(k, (same.get(k) ?? 0) + 1); }
    for (const [far, id] of /*shaders*/fx.order(/*/shaders*/inOrder(world, view)/*shaders*/, {
      world, g, dpr, cw, ch, hud, along: share, rect, on: (to) => { g = to; }, under: () => { g.globalAlpha = 1; tiles(); tiles = () => {}; dots?.draw(g, world, view.scale, view.ox, view.oy, image); },
      image: (id) => { const p = world.get(id, 'sprite')?.image as string, im = p ? image(p) : null, an = im && world.get(id, 'anim'), n = Math.max(1, (an?.frames as number) || 1), c = Math.min(n, (an?.cols as number) || n); return im ? [im.naturalWidth / c, im.naturalHeight / Math.ceil(n / c)] : undefined; },
    })/*/shaders*/) {
      if (far >= 0) tiles(), tiles = () => {};
      /*shaders*/if (fx.drawn(id)) continue;/*/shaders*/
      const sp = world.get(id, 'sprite'), [x, y, w, h, u, deg] = rect(id);
      const color = (sp?.color as string) ?? 'white', dress = plain && (world.has(id, 'vel') || !(same.get(`${w} ${h}`)! > 40));
      const one = (): void => {
      /*alpha*/g.globalAlpha = (sp?.alpha ?? 100) / 100;/*/alpha*/
      g.fillStyle = color !== 'white' ? color : world.has(id, 'solid') || world.has(id, 'button') ? '#404858' : '#d7dbe2';
      /*ui*/ui.tint(g, world, id, stateOf(id, [x, y, w, h]));/*/ui*/
      const im = sp?.image ? image(sp.image as string) : null;
      /*crop*/const cut = crops.length > 0 && world.has(id, 'vel') && !world.has(id, 'pin');
      if (cut) { g.save(); g.beginPath(); for (const c of crops) g.rect(c[0], c[1], c[2], c[3]); g.clip(); }/*/crop*/
      // In 2D only a turn about z shows; it goes around the box's centre.
      const turn = deg * (Math.PI / 180);
      let gx = x + w / 2, gy = y + h / 2;
      // A sheet of frames shows one of them, mirrored when the entity looks left.
      const an = im && world.get(id, 'anim'), flip = an && an.face === -1;
      if (turn || an) {
        g.save();
        g.translate(gx, gy);
        g.rotate(turn);
        if (flip) g.scale(-1, 1);
        g.translate(-gx, -gy);
      }
      if (an) {
        // The whole sheet is drawn behind a window one frame wide. (A source rectangle
        // would be shorter, but an SVG without its own size does not take one reliably.)
        g.beginPath();
        g.rect(x, y, w, h);
        g.clip();
        // A sheet of rows has `cols` frames to a row, read left to right and then down.
        const all = Math.max(1, an.frames as number), cols = Math.min(all, (an.cols as number) || all), f = frameOf(world, id);
        g.drawImage(im!, x - (f % cols) * w, y - Math.floor(f / cols) * h, cols * w, Math.ceil(all / cols) * h);
      } else /*art*/if (art && !im && ar.thing(g, art, world, id, ar.pictureOf(world, id), x, y, w, h, u, g.fillStyle as string)) { /* drawn */ } else /*/art*/if (im) /*widgets*/wd.slice(g, world, id, im, x, y, w, h) || /*/widgets*/g.drawImage(im, x, y, w, h);
      else {
        // A polygon's corners are x,y pairs from its pos; one that does not name three is a box
        // (check says K338). Its glyph goes in the middle of its corners: inside it, not on its slope.
        const c = cornersOf(world, id), n = c.length;
        if (world.has(id, 'round') && !dress) {
          g.beginPath();
          // On a box that is not square: a capsule (the part capsule).
          /*capsule*/w !== h ? g.roundRect(x, y, w, h, Math.min(w, h) / 2) : /*/capsule*/g.arc(gx, gy, Math.min(w, h) / 2, 0, 2 * Math.PI);
          g.fill();
          /*art*/if (art) ar.shape(g, color === 'white' ? art.land : color, y, h, u);/*/art*/
        } else if (n) {
          g.beginPath();
          for (let i = 0; i < n; i += 2) g.lineTo(x + c[i] * u, y + c[i + 1] * u);
          [gx, gy] = middleOf(c, x, y, u);
          g.fill();
          /*art*/if (art) { g.closePath(); ar.shape(g, color === 'white' ? art.land : color, y, h, u); }/*/art*/
        } else if (dress) box(x, y, w, h, u, world.has(id, 'solid'), world.has(id, 'round'));
        else g.fillRect(x, y, w, h);
        if (/*art*/!art && /*/art*/sp?.glyph) {
          g.fillStyle = '#14161a';
          write(sp.glyph as string, { px: Math.min(w, h) * 0.7, x: gx, y: gy, align: 'center', base: 'middle' });
        }
      }
      if (turn || an) g.restore();
      /*crop*/if (cut) g.restore();/*/crop*/
      };
      if (low && (sp?.image || ['vel', 'pin', 'button', 'in'].some((c) => world.has(id, c)))) lift();
      if (!low) one(); else low.push([`${x} ${y} ${w} ${h} ${u} ${deg} ${color} ${sp?.glyph} ${sp?.alpha} ${cornersOf(world, id)} ${dress} ${world.has(id, 'solid')} ${world.has(id, 'round')}`, one]);
    }
    lift();
    /*alpha*/g.globalAlpha = 1;/*/alpha*/
    tiles();
    /*shaders*/if (!fx.done) /*/shaders*/dots?.draw(g, world, view.scale, view.ox, view.oy, image);
    /*art*/const title = art && ar.titleOf(world, cw / (Math.min(cw, ch) / 12), (id) => labelText(world, id));/*/art*/
    for (const id of world.query('label')) if (placed(world, id, view)) {
      /*art*/if (art) ar.ink(g, true, world.has(id, 'button') ? 0 : ar.plays(world) ? 0.2 : 0.8, id === title?.id ? title.size * Math.min(cw, ch) / 12 : 0);/*/art*/
      const l = world.get(id, 'label')!, r = rect(id);
      // Words with no box of their own over a 3D view, or at any place of the world, have a dark edge, to be read on whatever is there.
      const over = hud /*sign*/|| !!view.spots?.has(id)/*/sign*/;
      if (over/*art*/ && !art/*/art*/) { g.shadowColor = '#14161a'; g.shadowBlur = world.has(id, 'box') ? 0 : 14 * dpr; }
      /*widgets*/if (wd.rich(g, world, id, r, L.has(id))) continue;/*/widgets*/
      /*ui*/if (ui.label(g, world, id, r, L.has(id))) continue;/*/ui*/
      g.fillStyle = l.color === 'white' ? '#d7dbe2' : (l.color as string);
      write(labelText(world, id), wordsOf(world, id, r), g.shadowBlur > 0);
    }
    g.shadowBlur = 0;
    /*art*/if (art) ar.ink(g, false);/*/art*/
    // A control under the pointer has a light edge, one held down a dark one, unless its theme gives colours.
    /*hover*/for (const id of world.query('box')) if (['button', 'slider', 'field'].some((c) => world.has(id, c)) && placed(world, id, view)) {
      const r = rect(id), s = stateOf(id, r);
      if (!s || world.get(id, 'theme')?.[s > 1 ? 'press' : 'hover']) continue;
      g.lineWidth = s + 1;
      g.strokeStyle = s > 1 ? '#0008' : '#fff9';
      const d = s / 2 + 0.5;
      g.strokeRect(r[0] + d, r[1] + d, r[2] - 2 * d, r[3] - 2 * d);
    }/*/hover*/
    /*ui*/ui.over(g, world, rect);/*/ui*/
    /*widgets*/wd.over(g, world, rect);/*/widgets*/
  };

  // To any tick, silently. Going back runs again from the start with the same input, which
  // gives the same states. It stops where a scene is loaded. A reload (`play`) runs again from
  // the start (`from0`) and may stop on the way, at a time (`until`).
  const forward = (t: number/*play*/, from0 = false, until = Infinity/*/play*/): void => {
    if (t < world.tick/*play*/ || from0/*/play*/) {
      const was = log, last = ahead;
      reset();
      log = was;
      ahead = last;
      if (replay === null) script = parseInput(was.join('\n'), 'input');
    }
    const over = (): boolean => world.events.some((e) => e.name === 'load' && !!e.a);
    while (world.tick < t && !over()/*play*/ && performance.now() < until/*/play*/) { step(world, script); evalTick(world, expects); /*play*/changes?.(world);/*/play*/ dots?.update(world); }
    heard = world.events.length;
  };
  // To any tick, back or forward, paused.
  const seek = (t: number): void => {
    paused = true;
    forward(t);
    draw();
    hud();
  };

  // A built game is for players: the side panel is the developer's, and is there only if
  // the build asked for it (--panel) or the page is opened with ?panel.
  const bare = !!cfg.built && !cfg.panel && !asked.has('panel');
  document.body.classList.toggle('bare', bare);

  /*play*/
  // What frames take, for the profiler (`kiln.stats()`) and the panel: milliseconds in ticks, in
  // drawing on this thread, and on the GPU where the browser tells (WebGPU's timestamp-query, a
  // frame or two late). The last frame, and the mean of the last 60.
  const split = { sim: 0, draw: 0, along: 1, frames: 0, ring: new Float64Array(120) };
  const mean = (k: number): number => { let s = 0; const n = Math.min(split.frames, 60); for (let i = 0; i < n; i++) s += split.ring[i * 2 + k]; return n ? s / n : 0; };
  // Only a page a person looks at keeps the GPU's clock running (?offscreen is for pictures).
  const clock = !asked.has('offscreen');
  const fixed = (n: number): string => n.toFixed(2);

  // A game file saved while the game plays (borrow 41). The input so far runs again on the new
  // scene and scripts up to the tick the game is at, and the game goes on from there, paused or
  // not as it was. That run is drawn as it goes: after `SLICE` ms the picture so far, then on (the panel says to
  // which tick). What is drawn is always the new code's own state from the start, never the old state carried on.
  // Once it is there, each tick is held against the same tick run again on the code before, a
  // little in each frame, and the first that differs is told (`at`: 0 when they differ before any
  // step; null when none does; no `at` when a file changed again before that was known). A scene or
  // script that does not load leaves the game on the code it had.
  interface Reload { files: string[]; tick: number; at?: number | null; reached: number; error?: string }
  const reloads: Reload[] = [], SLICE = 30;
  const said = (r: Reload): string => r.error ? `failed, the code before goes on: ${r.error}`
    : `${r.at === undefined ? 'not compared: changed again' : r.at === null ? `same through tick ${r.reached}` : `differs first at tick ${r.at}`}${r.reached < r.tick ? `, ends at tick ${r.reached}` : ''}`;
  // The panel's base for a save is the scene as now read.
  let reread: ((text: string) => void) | undefined;
  let version = 0, asks = 0, comparing = false, queue = Promise.resolve();
  // The new code on the screen: when its first picture was drawn and when it was at the tick the game was at.
  const news: { files: string[]; first: number; there: number }[] = [];
  // What a code is beside its scene and scripts: the components it defines and, once a scene has rigid bodies shaped by a
  // model (src/shapes.ts), those shapes.
  let shapes: typeof import('../src/shapes.ts') | undefined;
  const shapely = async (text: string): Promise<void> => { if (/^\s+rigid\s+(shape=)?(hull|mesh)(\s|$)/m.test(text)) shapes ??= await import('../src/shapes.ts'); };
  interface Defs { parts: typeof registry; models?: typeof import('../src/shapes.ts').MODELS }
  const defined = (): Defs => ({ parts: new Map(registry), models: shapes && new Map(shapes.MODELS) });
  const define = (defs: Defs): void => {
    registry.clear();
    for (const [k, v] of defs.parts) registry.set(k, v);
    if (shapes && defs.models) { shapes.MODELS.clear(); for (const [k, v] of defs.models) shapes.MODELS.set(k, v); }
  };
  const SHOWN = /\.(svg|png|jpe?g|webp|gif|mp3|ogg|wav|gdshader)$/i, MODEL = /\.(obj|gltf|glb|bin)$/i;
  // The next frame; a page nobody looks at has none, and goes on without.
  const soon = (): Promise<unknown> => new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 200); });
  const ends = (w: World): boolean => w.events.some((e) => e.name === 'load' && !!e.a);
  const reload = async (files: string[]): Promise<void> => {
    // A new path each time, so a script and what it imports are fetched again, not taken from the cache.
    const base = new URL(`v/${++asks}/game/`, location.href), r: Reload = { files, tick: 0, reached: 0 };
    // The page around a shared game hears of it by the event (web/shareframe.ts).
    const report = (): void => { reloads.push(r); console.info(`reload ${files.join(' ')}: ${said(r)}`); dispatchEvent(new CustomEvent('kiln reload', { detail: r })); };
    const names = new Set(files.map((f) => new URL(f, GAME).href)), pictures = renew(names, base), tunes = sounds?.renew?.(names), meshes = view3?.renew?.(names), drawing = shaders.renew(names, base);
    await shapely(sceneText);
    // Nothing of the state comes from a picture, a sound or a model that is only drawn: what is seen and heard changes,
    // and the game goes on. A model that shapes a rigid body (or a file beside one) is run again like a scene.
    const bodies = shapes ? shapes.shapeModels(sceneText).map((m) => new URL(m, GAME).href) : [];
    if (files.every((f) => SHOWN.test(f) || (MODEL.test(f) && !bodies.includes(new URL(f, GAME).href) && !(bodies.length && /\.bin$/i.test(f))))) {
      await Promise.all([pictures, tunes]);
      const wrong = [...await meshes ?? [], ...await drawing], now = Date.now();
      // One that cannot be read leaves the model or the shader that was there.
      if (wrong.length) r.error = wrong.join('; ');
      $('error').textContent = r.error ? `reload: ${r.error}` : '';
      if (!r.error) news.push({ files, first: now, there: now });
      r.tick = r.reached = world.tick;
      r.at = null;
      return report();
    }
    const mine = ++version;
    const text0 = sceneText, mods0 = mods, defs0 = defined();
    // The keys held go on being held: the run from the start lets go of them (`reset`), and their letting go would be lost.
    const down = [...held];
    let ran = false;
    catching = fetching = true;
    comparing = false;
    try {
      const res = await fetch(new URL(cfg.scene, base));
      if (!res.ok) throw new Error(`E K001 cannot read scene '${cfg.scene}'`);
      const text = await res.text(), next = await scripts(text, base);
      await loadBackend(physicsOf(text), cfg.scene);
      await shapely(text);
      const t = (r.tick = goal = world.tick);
      sceneText = text;
      mods = next;
      reread?.(text);
      ran = true;
      const n = { files, first: 0, there: 0 };
      for (let until = performance.now() + SLICE, start = true; ; until = performance.now() + 2 * SLICE) {
        forward(t, start, until);
        start = fetching = false;
        if (world.tick >= t || ends(world)) break;
        // The page's own frame draws it (a second drawing would only make a slow 3D view slower), and it goes out
        // before the next slice: a frame's promise runs on before the frame is painted, a timer after.
        await soon();
        if (!n.first) { n.first = Date.now(); news.push(n); }
        await new Promise((r) => setTimeout(r));
      }
      r.reached = world.tick;
      $('error').textContent = '';
      n.there = Date.now();
      if (!n.first) { n.first = n.there; news.push(n); }
    } catch (e) {
      r.error = (e as Error).message.split('\n')[0];
      // A script may have defined components before it failed.
      define(defs0);
      sceneText = text0;
      mods = mods0;
      // The new code failed while it ran: back to the old, at the same tick.
      if (ran) forward(r.tick, true);
      $('error').textContent = `reload: ${r.error}`;
    }
    catching = fetching = false;
    if (ran) for (const k of down) held.add(k);
    // A shared game (web/shareframe.ts) is changed by a person who looks at it: its frames are the game's, not a comparison's.
    if (r.error || cfg.built) return report();
    // Not waited for: the next change of a file is shown first.
    comparing = true;
    void differs(r, mine, [text0, mods0, defs0], sceneText, defined()).finally(() => { if (mine === version) comparing = false; report(); });
  };
  // The first tick up to `r.reached` at which the two codes differ, on worlds of its own. The game
  // plays on between its slices, on the definitions it has.
  const whole = (w: World): string => serialize(w) + physicsHash(w);
  type Code = [text: string, mods: Mods, defs: Defs];
  const differs = async (r: Reload, mine: number, a: Code, text: string, now: Defs): Promise<void> => {
    const input = replay === null ? log.filter((l) => parseInt(l) < r.reached).join('\n') : replay;
    // The picture goes out first.
    await soon();
    await soon();
    if (mine !== version) return;
    // Scripts of its own, from a path of their own: what one keeps in a variable (against `guide script`) is not the played game's.
    const copies = await found(text, new URL(`v/${++asks}/game/`, location.href), false);
    if (mine !== version) return;
    // The definitions are changed and put back (`now`) with no wait between, here and in each slice below: no frame,
    // event or timer ever comes upon any but the played game's own.
    let sides: Side[];
    try {
      const b: Code = [text, used(copies), now];
      sides = [a, b].map(([text, m, defs]) => {
        define(defs);
        const w = fresh(text, m);
        changes?.(w);
        return { w, defs, input: parseInput(input, 'input') };
      });
    } finally { define(now); }
    const [x, y] = sides;
    interface Side { w: World; defs: Defs; input: InputScript }
    const on = (s: Side): void => { if (s.w.tick < r.reached && !ends(s.w)) { define(s.defs); step(s.w, s.input); changes?.(s.w); } };
    try {
      for (let until = performance.now() + 6; ;) {
        define(x.defs);
        const was = whole(x.w);
        define(y.defs);
        if (was !== whole(y.w)) { r.at = y.w.tick; return; }
        if (y.w.tick >= r.reached || ends(y.w)) { r.at = null; return; }
        on(x);
        on(y);
        if (performance.now() < until) continue;
        define(now);
        await soon();
        if (mine !== version) return;
        until = performance.now() + 6;
      }
    } catch {
      // One of the two throws here, where the other went on.
      r.at = y.w.tick;
    } finally {
      if (mine === version) define(now);
      freeLink(x.w);
      freeLink(y.w);
    }
  };
  const changed = cfg.watch ? new EventSource('changes') : null;
  // A network game is the same on both sides: one side does not change its code alone.
  if (changed) changed.onmessage = (e) => { if (!net) queue = queue.catch(() => {}).then(() => reload(JSON.parse(e.data))); };
  /*/play*/

  const hud = (): void => {
    /*play*/panel?.();/*/play*/
    if (bare) {
      // What a player of a network game must still see: waiting, gone, out of sync.
      const s = net?.session();
      $('note').textContent = net && (!s || s.desync != null) ? net.status() : '';
      return;
    }
    $('state').textContent = `scene ${cfg.scene}\nmode  ${replay === null ? 'live input' : 'replaying input script'}${paused ? ' (paused)' : ''}\ntick  ${world.tick}\nhash  ${hash(world)}${net ? `\nnet   ${net.status()}` : ''}`/*play*/ + `\nframe ${fixed(mean(0))} sim ${fixed(mean(1))} draw${(view3?.stats?.gpu ?? -1) < 0 ? '' : ` ${fixed(view3!.stats!.gpu)} gpu`} ms${catching && !fetching ? `\nreload the new code, running on to tick ${goal}` : comparing ? '\nreload shown, comparing with the code before' : reloads.length ? `\nreload ${said(reloads[reloads.length - 1])}` : ''}`/*/play*/;
    const ex = $('expects');
    ex.replaceChildren(...expects.map((e) => {
      const d = document.createElement('div');
      const [how, says] = e.ok === undefined ? ['open', '....'] : e.ok ? ['pass', 'pass'] : ['fail', 'FAIL'];
      d.className = how;
      d.textContent = `${says} ${e.text}${how === 'open' || !e.note ? '' : ` -- ${e.note}`}`;
      return d;
    }));
    if (!expects.length) ex.textContent = '(scene has no expect lines)';
    $('events').textContent = world.events.slice(-8).map((e) => `${e.tick} ${e.name} ${e.a} ${e.b}`).join('\n') || '(none yet)';
  };

  if (cfg.scenes?.length > 1) {
    const pick = $('scenes') as HTMLSelectElement;
    for (const name of cfg.scenes) pick.add(new Option(name.replace(/\.kiln$/, ''), name, false, name === cfg.scene));
    pick.onchange = () => { location.search = `?scene=${encodeURIComponent(pick.value)}`; };
    $('scenes-label').hidden = false;
  }

  reset();
  // Only a build with a scene for two or more (`world players=`) keeps this.
  /*net*/if (asked.has('net') && world.players > 1 && replay === null) {
    // A session is driven from the start and cannot be restarted or stepped back by one side.
    net = (await part(import('./netplay.ts')))?.join(asked.get('net')!, asked.get('room') ?? cfg.scene, world.players, () => world, held) ?? null;
    /*ui*/if (net) Object.assign(ui.pointer, { lag: 2, sees: (id: number) => !hides(world, id, view.me) });/*/ui*/
  }/*/net*/
  // Every key belongs to the game: restarting, pausing and muting are the page's buttons (the
  // developer page's), never keys a game might want (P to pause its own way, R to restart, M).
  addEventListener('keydown', (e) => {
    /*ui*/if (ui.type(world, e, press)) return wake();/*/ui*/
    // A repeat of a key this page has not seen go down is one held since the scene before: a press.
    const id = e.code || e.key;
    if (e.repeat && downs.has(id)) return;
    wake();
    // With Shift a letter comes as a capital: the same key. One whose character says nothing here (Hangul, Shift and a
    // digit) is the letter or digit of its place.
    let k = e.key[1] ? e.key : e.key.toLowerCase();
    if (!KEYS[k] && !named(k)) k = e.code.replace(/Key|Digit/, '').toLowerCase();
    let gives = [KEYS[k], named(k)!].filter(Boolean);
    if (gives[0]) e.preventDefault();
    /*letters*/if (!net) gives = meant(k, gives, world, askedFor);/*/letters*/
    downs.set(id, gives);
    for (const a of gives) press(a, true);
  });
  // One key let go, or all: what is held when the window loses the focus (another window, another tab) never comes up here,
  // nor, on a Mac, what is let go while Cmd is down.
  const letGo = (one?: string): void => {
    for (const [id, gives] of downs) if (!one || id === one) {
      downs.delete(id);
      // Another key that gives the same holds it still (D and the right arrow).
      for (const a of gives) if (![...downs.values()].flat().includes(a)) press(a, false);
    }
  };
  addEventListener('keyup', (e) => letGo(e.key === 'Meta' ? '' : e.code || e.key));
  addEventListener('blur', () => letGo());
  // The pointer over the 2D view, in world units, and its button (`mouse`): input like a key,
  // recorded as `TICK pointer X Y` at most once a tick, and replayed.
  const point = (e: PointerEvent): void => {
    if (!mouse || replay !== null || !canvas3.hidden) return;
    const x = Math.round(((e.offsetX - view.ox) / view.scale) * ONE), y = Math.round(((e.offsetY - view.oy) / view.scale) * ONE);
    pointed(x, y);
  };
  const pointed = (x: number, y: number): void => {
    /*play*/if (late(() => pointed(x, y), true)) return;/*/play*/
    // The tick the button goes down in keeps the place it went down at: a move after it is the next tick's (src/prove.ts `point`).
    const w = world.tick, t = w + +!!script.get(w)?.some(([a, d]) => a === 'mouse' && d);
    const seen = (n: number): string | undefined => script.get(n)?.find((s) => s[0][0] === '@')?.[0], now = seen(t) ?? seen(w);
    if (now ? now === `@${x},${y}` : world.pointer?.x === x && world.pointer?.y === y) return;
    cut();
    const at = `${t} pointer `;
    log = log.filter((l) => !l.startsWith(at));
    log.push(`${at}${(x / ONE).toFixed(5)} ${(y / ONE).toFixed(5)}`);
    const list = (script.get(t) ?? []).filter((s) => s[0][0] !== '@');
    list.push([`@${x},${y}`, true]);
    script.set(t, list);
  };
  canvas.addEventListener('pointermove', point);
  canvas.addEventListener('pointerdown', (e) => { wake(); if (mouse) { point(e); press('mouse', true); } });
  addEventListener('pointerup', () => { if (audio) wake(); if (mouse) press('mouse', false); });
  // A click or tap on a button's box, as drawn, is input like a key: recorded and replayed.
  canvas.addEventListener('pointerdown', (e) => {
    for (const id of world.query('button', 'box')) {
      const [x, y, w, h] = rect(id), dx = e.offsetX - x, dy = e.offsetY - y;
      if (dx >= 0 && dx < w && dy >= 0 && dy < h) { wake(); press(`tap:${world.names[id]}`, true); }
    }
  });
  /*hover*/const at = (e: PointerEvent, d = hd) => { hx = e.offsetX; hy = e.offsetY; hd = d; };
  canvas.addEventListener('pointermove', (e) => at(e));
  canvas.addEventListener('pointerdown', (e) => at(e, 1));
  canvas.addEventListener('pointerleave', () => { hx = -1; });
  addEventListener('pointerup', () => { hd = 0; });/*/hover*/
  /*widgets*/wd.hook(canvas, () => world, rect, press, wake);/*/widgets*/
  /*ui*/ui.hook(canvas, () => world, rect, press, wake);/*/ui*/
  // Touch controls: shown where the main pointer is a finger (or with ?pad=1 to try them).
  const pad = $('pad');
  pad.hidden = !(matchMedia('(pointer: coarse)').matches || asked.has('pad'));
  for (const b of pad.querySelectorAll<HTMLButtonElement>('button')) {
    const action = b.dataset.action!;
    const set = (down: boolean) => (e: Event): void => {
      e.preventDefault();
      if (down) wake();
      b.classList.toggle('on', down);
      press(action, down);
    };
    b.addEventListener('pointerdown', set(true));
    for (const up of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(up, set(false));
  }

  $('restart').onclick = () => void (net/*play*/ || late(reset)/*/play*/ || reset());
  $('pause').onclick = () => void (paused = !paused);
  $('mute').onclick = () => void sounds?.mute((muted = !muted));
  $('copy').onclick = () => navigator.clipboard.writeText(/*play*/before + /*/play*/log.join('\n') + '\n');

  // Fixed-step loop: wall-clock time only decides how many ticks to run, never what a tick does.
  // A frame drawn between ticks shows the share of the next tick that has gone by.
  let last = performance.now(), acc = 0, blind = 2;
  const frame = (now: number): void => {
    /*play*/if (fetching) return void requestAnimationFrame(frame);/*/play*/
    // No tick is played until the 3D view is there and has drawn once, and that drawing's time (shaders are made in it) is not
    // caught up on: the game would run on unseen, and on a slow machine its ticks held the view and the first key back.
    if (view3Asked && view3 === undefined) blind = 3;
    // The first tick then falls due half way between two frames: on a 60 Hz screen a frame is as long as a tick, and begun
    // on the edge between the two the frames had none and two ticks in turns.
    if (blind && blind--) last = now, acc = 500 / world.hz;
    const ms = Math.min(now - last, 250);
    acc += ms;
    last = now;
    const dt = 1000 / world.hz;
    pads(ms);
    /*play*/const t0 = performance.now();/*/play*/
    while (acc >= dt) { acc -= dt; if (!paused/*play*/ && !catching/*/play*/) tick(); }
    /*play*/const t1 = performance.now();/*/play*/
    draw(paused ? 1 : acc / dt, true);
    /*play*/
    split.sim = t1 - t0;
    split.draw = performance.now() - t1;
    split.along = acc / dt;
    const at = (split.frames++ % 60) * 2;
    split.ring[at] = split.sim;
    split.ring[at + 1] = split.draw;
    if (clock && view3?.stats) view3.stats.time = true;
    /*/play*/
    hud();
    requestAnimationFrame(frame);
  };
  // Drawn before anything can be pressed: a place in the view is read by how it was last drawn.
  draw();
  requestAnimationFrame(frame);

  /*play*/if (!cfg.built) panel = (await part(import('./inspect.ts')))?.inspect({ world: () => world, seek, rect, canvas, spot: (x, y) => [(x - view.ox) / view.scale, (y - view.oy) / view.scale], canvas3, pick: (x, y) => view3?.pick?.(x, y) ?? [], ground: (x, y, at) => view3?.ground?.(x, y, at), scene: cfg.scene, text: sceneText, wants: (k) => asksFor(named(k)!, world, askedFor), onStep: (f) => { changes = f; }, onReload: (f) => { reread = f; } });/*/play*/

  // For inspection and automated checks from the console.
  Object.assign(window, {
    kiln: {
      get world() { return world; },
      hash: () => hash(world),
      net: () => net?.session(),
      reset,
      seek,
      /** Step synchronously until the given tick (ignores pause). */
      runTo: (t: number) => { paused = true; pads(); while (world.tick < t) tick(); draw(); hud(); return hash(world); },
      inputLog: () => /*play*/before + /*/play*/log.join('\n'),
      beeps: () => beeps,
      /** Sound files started so far, once they have all arrived. */
      sounds: async () => { await Promise.all(loading); return sounds?.played ?? []; },
      /*mix*/starts: async () => { await Promise.all(loading); return sounds?.starts ?? []; },/*/mix*/
      /** The game view as a PNG data URL, once every asset the frame asks for has arrived. */
      shot: async () => {
        /*play*/taking++;
        try {/*/play*/
        draw();
        // Arriving assets can ask for more, so wait until a draw adds nothing new.
        for (let seen = -1; seen !== loading.length;) { seen = loading.length; await Promise.all(loading); draw(); }
        const use3 = !canvas3.hidden;
        const pixels = use3 ? await view3!.read?.() : null;
        const copy = document.createElement('canvas'), c2 = copy.getContext('2d')!;
        if (pixels) {
          copy.width = pixels.width;
          copy.height = pixels.height;
          c2.putImageData(new ImageData(pixels.rgba, pixels.width, pixels.height), 0, 0);
        } else if (use3 && !canvas.hidden) {
          copy.width = canvas3.width;
          copy.height = canvas3.height;
          c2.drawImage(canvas3, 0, 0);
        } else return { renderer: use3 ? view3!.name : '2d', png: (use3 ? canvas3 : canvas).toDataURL('image/png') };
        // The screen's layer of a 3D game goes over the picture, as it does on the page.
        if (!canvas.hidden) c2.drawImage(canvas, 0, 0, copy.width, copy.height);
        return { renderer: view3!.name, png: copy.toDataURL('image/png') };
        /*play*/} finally { taking--; }/*/play*/
      },
      expects: () => expects.map((e) => `${e.ok === undefined ? 'open' : e.ok ? 'pass' : 'FAIL'} ${e.text}`),
      /*play*/
      /** Draw a frame as the loop does, `along` of the way to the next tick (left out: the tick as it is). */
      draw: (along?: number) => draw(along),
      /** The 3D view, once a scene with an eye has asked for it. */
      get view3() { return view3; },
      /**
       * What the last frame of the page's own loop took (ms in ticks, in drawing, on the GPU: -1
       * when unknown), the share of a tick piled up after its ticks (`along`: it is drawn there
       * unless paused), means of the last 60 frames, and the 3D renderer's counts and step (WebGPU). `gpu: true`
       * starts the GPU's clock where the browser has one.
       */
      stats: (o: { gpu?: boolean } = {}) => {
        const s = view3?.stats;
        if (s && o.gpu) s.time = true;
        return { sim: split.sim, draw: split.draw, gpu: s?.gpu ?? -1, along: split.along, frames: split.frames, mean: { sim: mean(0), draw: mean(1) }, drawn: s?.drawn, shadow: s?.shadow, culled: s?.culled, step: s?.step };
      },
      /** What each reload found: the files, the tick it ran to, the first that differs (null: none), the tick reached. */
      reloads: () => reloads.slice(),
      /** When each reload's first picture was drawn, and its picture at the tick the game was at (Date.now()). */
      news: () => news.slice(),
      /** Whether the server is telling this page of changed files (`play`). */
      watching: () => changed?.readyState === EventSource.OPEN,
      /** Each file of the game the page fetched: its bytes over the wire and in all, and the milliseconds it took. */
      assets: () => (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((r) => r.name.startsWith(GAME.href)).map((r) => ({ name: r.name.slice(GAME.href.length), sent: r.transferSize, bytes: r.decodedBodySize, ms: r.duration })),
      /*/play*/
    },
  });
  (window as any).kilnLost?.();
} catch (e) {
  // The panel is where an error is read.
  document.body.classList.remove('bare');
  $('error').textContent = (e as Error).message;
  // A file that did not arrive opens the page once more (index.html).
  (window as any).kilnLost?.(e);
  throw e;
}
