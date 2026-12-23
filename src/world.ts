import { Table, rowOf, tableOf } from './store.ts';

export type FieldType = 'fx' | 'int' | 'str';
/** `def` undefined means the field is required. */
/** `hide`: kept by the engine for itself; the component reference (`schema`, `guide`) does not show it. */
export interface Field { name: string; type: FieldType; def?: number | string; hide?: boolean }
/** `topic`: documented in `guide TOPIC`; the core guide only names it. */
/** The smallest edition that has a feature (docs/EDITIONS.md). Each contains the ones before it. */
export type Edition = 'lite' | 'standard';
/** What an edition is measured on; a game's edition is the highest of its axes. */
export type Axis = 'drawing' | 'physics' | 'world' | 'network';
/** `needs`: set when the component is not in Lite: the axis it counts on and the edition that has it. */
export interface CompDef { name: string; doc: string; fields: Field[]; topic?: string; needs?: [Axis, Edition] }
export type Comp = Record<string, number | string>;
/**
 * A component as the code that runs it reads it: each field is what the component's
 * definition says (the scene parser has checked it), so a line does not say `as number`
 * again. A cast in brackets stays in a built file as the brackets and a space; the step
 * alone had 110 casts. Use it where a component is read many times; `Comp` elsewhere.
 */
export type Vals = Record<string, any>;
export interface GameEvent { tick: number; name: string; a: string; b: string }
export type System = (w: World) => void;
/** What a ray met: the entity (a tile's map), where, which way its side faces there (length 65536), and how far that is. All fixed-point. */
export interface Hit { id: number; x: number; y: number; z: number; nx: number; ny: number; nz: number; dist: number }

/** What `rigid` and `joint` accept. */
export const SHAPES = ['box', 'ball', 'capsule', 'cylinder', 'cone', 'hull', 'mesh'];
export const JOINTS = ['fixed', 'ball', 'hinge', 'slider', 'rope', 'spring'];

export const registry = new Map<string, CompDef>();

export function defineComponent(name: string, doc: string, fields: Field[] = [], topic?: string, needs?: [Axis, Edition]): void {
  const def: CompDef = { name, doc, fields };
  if (topic) def.topic = topic;
  if (needs && needs[1] !== 'lite') def.needs = needs;
  registry.set(name, def);
}

const f = (name: string, type: FieldType, def?: number | string): Field => ({ name, type, def });

defineComponent('pos', 'corner with the smallest x, y, z',
  [f('x', 'fx'), f('y', 'fx'), f('z', 'fx', 0)]);
defineComponent('vel', 'velocity in units/second', [f('x', 'fx', 0), f('y', 'fx', 0), f('z', 'fx', 0)]);
defineComponent('box', 'axis-aligned size on x, y and (3D) z; for collision and triggers', [f('w', 'fx'), f('h', 'fx'), f('d', 'fx', 65536)]);
defineComponent('solid', 'blocks entities that have pos+vel+box');
defineComponent('push', 'on a solid: movers shove it instead of stopping (one at a time; not along y under gravity)');
// Only a game with the part `oneway` carries it (src/build.ts, MARKED; the step's side is marked in src/sim.ts).
/*oneway*/defineComponent('oneway', 'on a solid: blocks only what comes down onto its top along gravity (a one-way platform); a ctrl body on it drops through with down and up. On tiles: chars, the characters that do so',
  [f('chars', 'str', '')], 'platform');/*/oneway*/
// Only a game with the part `blocked` carries it (src/build.ts, MARKED; the step's side is marked in src/sim.ts, the kernel and src/expect.ts).
/*blocked*/defineComponent('blocked', 'on a mover: engine-set each tick to the name of what stopped its left, right, up, down (y), back (-z), front (+z) side; \'\': nothing did (none in an expect)',
  [f('left', 'str', ''), f('right', 'str', ''), f('up', 'str', ''), f('down', 'str', ''), f('back', 'str', ''), f('front', 'str', '')], 'rays');/*/blocked*/
// Only a game with the part `pass` carries it (src/build.ts, MARKED; the step's side is marked in src/sim.ts, the bodies' in src/rigid.ts).
/*pass*/defineComponent('pass', 'what: names or #tags, joined by commas. It and they go through each other: neither blocks, pushes or carries the other (one side says it), and nav takes it for open ground. For solids, tiles, movers, crates; rigid: physics=rapier only. The rest blocks as before; triggers see both',
  [f('what', 'str')], 'platform');/*/pass*/
// Only a game with the part `surface` carries it (src/build.ts, MARKED; the step's side is marked in src/sim.ts, the bodies' in src/rigid.ts).
/*surface*/defineComponent('surface', 'on a solid or tiles: friction 0.5 is any other ground, 0.05 ice, 1 rubber; bounce: the share of its speed what hits it comes back with (0.9: a trampoline). On tiles, chars: the characters it is for (none: all)',
  [f('friction', 'fx', 32768), f('bounce', 'fx', 0), f('chars', 'str', '')], 'ground');/*/surface*/
defineComponent('round', 'its outline is the circle inside its box (not square: a capsule), for blocking, triggers and reach; x and y only', [], 'shapes');
defineComponent('poly', 'outline: polygon, corners x,y from pos (0,2,4,0,4,2: a ramp); may bend inwards. poly turned: its box as rot or quat turns it (a ramp in 3D)', [f('pts', 'str')], 'shapes');
defineComponent('bounce', 'share of speed kept off what stops it; round with 0: rolls off corners, slopes', [f('keep', 'fx', 65536)], 'shapes');
defineComponent('friction', 'on a mover: it loses K of its speed each second (at 6 with friction 3: still after 2 seconds). A body under gravity loses it only on the ground', [f('k', 'fx')], 'shapes');
defineComponent('body', 'gets gravity; rides what it stands on. step=H: climbs ledges and slopes up to H. Engine-set: grounded, ride',
  [f('grounded', 'int', 0), f('ride', 'str', ''), f('step', 'fx', 0)]);
defineComponent('ctrl', 'input-driven. jump=0: 4-way (a body under gravity only walks). jump>0: platformer, up jumps when grounded. plane=xz (3D): up/down walk along z, `a` jumps. player: whose keys',
  [f('speed', 'fx'), f('jump', 'fx', 0), f('plane', 'str', 'xy'), f('player', 'int', 1)]);
// Only a game with the part `pad` carries it (src/build.ts, MARKED; the page's side is src/pad.ts).
/*pad*/
defineComponent('pad', 'a gamepad: map ACTION:SOURCE,... binds actions (left a enter c ...; pause restart mute: buttons of the page) and sx sy lt rt (stick, triggers) to buttons N, axes +N -N, - none; the rest keep the standard layout. dead: dead zone 0..1. rumble: EVENT:STRONG:SECONDS[:WEAK]. sx sy lt rt: the analog values, set by input. player: whose (guide pad)',
  [f('map', 'str', ''), f('dead', 'fx', 13107), f('rumble', 'str', ''), f('player', 'int', 1), f('sx', 'fx', 0), f('sy', 'fx', 0), f('lt', 'fx', 0), f('rt', 'fx', 0)], 'pad');
/*/pad*/
defineComponent('pace', 'walks to and fro on axis (x, y, z), min to max, at speed; needs vel',
  [f('axis', 'str'), f('min', 'fx'), f('max', 'fx'), f('speed', 'fx')]);
// Only a game with the part `nav` carries these (src/build.ts, MARKED).
/*nav*/
defineComponent('nav', 'walks to `to` (name or #tag) around solids. Needs vel and box (guide nav)',
  [f('to', 'str'), f('speed', 'fx'), f('reach', 'fx', 0), f('plane', 'str', 'xy'), f('cell', 'fx', 65536), f('event', 'str', ''), f('on', 'int', 0), f('nx', 'fx', 0), f('ny', 'fx', 0), f('there', 'int', 0), f('wary', 'int', 0), f('avoid', 'fx', 0), f('jump', 'fx', 0), f('air', 'fx', 0), f('mesh', 'int', 0), f('link', 'str', '')], 'nav', ['world', 'standard']);
defineComponent('navcost', 'cost K for mesh walkers (guide nav)', [f('k', 'fx')], 'nav', ['world', 'standard']);
defineComponent('navlink', 'mesh walkers go to TO (guide nav)',
  [f('to', 'str'), f('event', 'str', ''), f('oneway', 'int', 0)], 'nav', ['world', 'standard']);
/*/nav*/
defineComponent('tag', 'group label; refer to it as #name', [f('name', 'str')]);
defineComponent('trigger', 'emits event when target (name or #tag) starts overlapping. action: despawn-self, despawn-other, despawn:REF, load:FILE (emits load, opens FILE); join with +. exit: event as it leaves',
  [f('target', 'str'), f('event', 'str'), f('action', 'str', 'none')/*exit*/, f('exit', 'str', '')/*/exit*/]);
defineComponent('tiles', 'grid of cells at pos. solid: characters that block. spawn: CHAR:PREFAB (o:coin,@:hero), spawned on load. paint: CHAR:COLOR or, in 2D, CHAR:IMAGE (#:teal,.:grass.svg). plane=xz: a 3D floor plan (rows run along z), depth is the wall height',
  [f('size', 'fx', 65536), f('solid', 'str', '#'), f('spawn', 'str', ''), f('depth', 'fx', 65536), f('plane', 'str', 'xy'), f('paint', 'str', '')]);
// layer (2D, the part `layer`) is which is drawn over which (src/view2.ts `inOrder`).
// alpha and parallax (2D) are the parts `alpha` and `parallax`: a game that names neither carries neither field. They are
// explained in `guide ui` (a tween fades a sprite), not in the core's line for sprite. `flat` (3D, the part `sign`) is in `guide sign`.
/*crop*/defineComponent('crop', '2D, on a board: what has vel is drawn only inside its box', [], 'view');/*/crop*/
defineComponent('sprite', 'glyph: char in the ASCII view. color: CSS color, transparent: not drawn. image: svg/png beside the scene. mesh (3D): .obj/.gltf/.glb, fitted to the box. layer (2D): 1 over the rest, -1 under; at 0 solids, others, then what has vel',
  [f('glyph', 'str', ''), f('color', 'str', 'white'), f('image', 'str', ''), f('mesh', 'str', '')/*alpha*/, f('alpha', 'int', 100)/*/alpha*//*parallax*/, f('parallax', 'int', 100)/*/parallax*//*sign*/, f('flat', 'int', 0)/*/sign*//*layer*/, f('layer', 'int', 0)/*/layer*/]);
/*play*/for (const x of registry.get('sprite')!.fields) if (['alpha', 'parallax', 'flat'].includes(x.name)) x.hide = true;/*/play*/
defineComponent('rot', 'turned angle degrees about axis (x, y, z) through the box centre, clockwise in 2D. spin: degrees/second. Collision turns with it, movers excepted (guide shapes)',
  [f('angle', 'fx', 0), f('spin', 'fx', 0), f('axis', 'str', 'z')], 'view');
defineComponent('quat', '3D turn as a unit quaternion, instead of rot. sx sy sz: degrees/second about world axes. Collides like rot',
  [f('x', 'fx', 0), f('y', 'fx', 0), f('z', 'fx', 0), f('w', 'fx', 65536), f('sx', 'fx', 0), f('sy', 'fx', 0), f('sz', 'fx', 0)], '3d', ['drawing', 'standard']);
// Only a game that names them (or has the part) carries these: `parent`, `body` (or a physics backend), `car`, `rules`
// (src/build.ts, MARKED). The 3D ones stay in every build: a 3D scene opened in a build without `3d` still runs, drawn in 2D.
/*parent*/
defineComponent('parent', 'carried by entity `to`: its middle x y z from that one\'s, in its turned axes; turns with it, then by its own rot',
  [f('to', 'str'), f('x', 'fx', 0), f('y', 'fx', 0), f('z', 'fx', 0)], 'view');
/*/parent*/
/*body*/
defineComponent('rigid', '2D on Box2D, 3D on Box3D (physics=rapier: Rapier): falls, tumbles; blocks movers, who shove it. shape: box, ball, capsule, cylinder, cone (the three stand along y), hull (of its sprite mesh), mesh (its triangles; stands still). damp, spin: share of speed, of turning lost a second. ccd=1: never passes a thin wall',
  [f('shape', 'str', 'box'), f('density', 'fx', 65536), f('bounce', 'fx', 0), f('friction', 'fx', 32768), f('damp', 'fx', 0), f('spin', 'fx', 0), f('ccd', 'int', 0)], 'physics', ['physics', 'standard']);
defineComponent('joint', 'on a rigid: ties it to the entity `to` (or world). kind: fixed, ball, hinge, slider, rope, spring (guide joints). break: lets go above that load, emits event',
  [f('kind', 'str'), f('to', 'str'), f('x', 'fx', 0), f('y', 'fx', 0), f('z', 'fx', 0), f('axis', 'str', 'z'), f('min', 'fx', 0), f('max', 'fx', 0), f('motor', 'fx', 0), f('power', 'fx', 0), f('length', 'fx', 0), f('stiff', 'fx', 0), f('damp', 'fx', 0), f('break', 'fx', 0), f('event', 'str', 'snap')], 'joints', ['physics', 'standard']);
defineComponent('impulse', 'on a rigid: one shove (mass x speed), then removed. ox oy oz: where it lands, from the centre; off the centre it also turns the body', [f('x', 'fx', 0), f('y', 'fx', 0), f('z', 'fx', 0), f('ox', 'fx', 0), f('oy', 'fx', 0), f('oz', 'fx', 0)], 'physics', ['physics', 'standard']);
defineComponent('force', 'on a rigid: a push every tick; ox oy oz as for impulse', [f('x', 'fx', 0), f('y', 'fx', 0), f('z', 'fx', 0), f('ox', 'fx', 0), f('oy', 'fx', 0), f('oz', 'fx', 0)], 'physics', ['physics', 'standard']);
defineComponent('drive', 'on a rigid: the keys push it (a ball that is rolled, not placed). power: the force. plane=xz: up/down along z; xy: along y. top: no push beyond this speed (0: none). Pair with rigid damp= so it slows by itself',
  [f('power', 'fx'), f('plane', 'str', 'xz'), f('top', 'fx', 0), f('player', 'int', 1)], 'physics', ['physics', 'standard']);
/*/body*/
/*car*/
defineComponent('car', 'driven: up speeds up, down brakes then reverses, left/right steer while it moves; slows by itself, never past top (off the #road: top*off). Needs pos vel box (body for ramps). path=x,z;x,z;..: the computer drives it through those points (or TAG: those entities by name). eye follows its heading. Engine-set: dir speed lap gate fin place times',
  [f('top', 'fx', 12 * 65536), f('accel', 'fx', 8 * 65536), f('brake', 'fx', 20 * 65536), f('turn', 'fx', 100 * 65536), f('road', 'str', ''), f('off', 'fx', 32768), f('low', 'fx', 0), f('back', 'str', ''), f('path', 'str', ''), f('player', 'int', 1),
    f('dir', 'fx', 0), f('speed', 'fx', 0), f('lap', 'int', 1), f('gate', 'int', 1), f('mark', 'int', 0), f('fin', 'int', 0), f('place', 'int', 1), f('times', 'str', ''), f('aim', 'int', 0), f('down', 'int', 0), f('stuck', 'int', 0)], 'cars');
defineComponent('race', 'laps through the #gates in name order (the first is the line), after a countdown of count seconds: no car moves before Go. Engine-set: t call time place total times over; end=EVENT when the player finishes',
  [f('laps', 'int', 3), f('gates', 'str', 'gate'), f('count', 'int', 3), f('end', 'str', 'finish'), f('t', 'int', 0), f('call', 'str', ''), f('time', 'fx', 0), f('place', 'int', 0), f('total', 'fx', 0), f('times', 'str', ''), f('over', 'int', 0)], 'cars');
/*/car*/
defineComponent('eye', '3D camera at the entity + offset, facing it. turn: degrees (90: +z to +x); keys follow (up: away). drag=1: drag/right stick turns it, 2: pointer lock. wall=1: stays before solids, ease=D: slides in over D',
  [f('x', 'fx'), f('y', 'fx'), f('z', 'fx'), f('fov', 'int', 55), f('turn', 'fx', 0), f('drag', 'int', 0), f('wall', 'int', 0)/*arm*/, f('ease', 'fx', 0), { name: 'wx', type: 'fx', def: 0, hide: true }, { name: 'wz', type: 'fx', def: 0, hide: true }/*/arm*/], '3d');
// cone and soft are the part `spot`, shadow the part `shade` (src/build.ts, MARKED): a game that names none of them carries neither.
defineComponent('light', '3D: point light at its middle, reaching range. cone=DEG: spot, down as rot turns; soft: fading share. shadow=1 casts (4 nearest)',
  [f('color', 'str', 'white'), f('range', 'fx', 6 * 65536), f('power', 'fx', 65536)/*spot*/, f('cone', 'fx', 0), f('soft', 'fx', 13107)/*/spot*//*shade*/, f('shadow', 'int', 0)/*/shade*/], '3d', ['drawing', 'standard']);
defineComponent('sky', '3D backdrop. light: day (0.2 night). fog: reach. env: PNG (backdrop=0 hides). WebGPU: bloom, ao, taa upscale, cascades 2-4, lamps N, cull=1 GPU, lod=N px LOD, vram=1 packed',
  [f('color', 'str', '#14161a'), f('light', 'fx', 65536), f('fog', 'fx', 60 * 65536), f('env', 'str', ''), f('backdrop', 'int', 1), f('bloom', 'fx', 0), f('ao', 'fx', 0), f('taa', 'fx', 0), f('cascades', 'int', 0), f('lamps', 'int', 0), f('cull', 'int', 0), f('lod', 'int', 0), f('vram', 'int', 0)/*grade*/, f('bright', 'fx', 65536), f('contrast', 'fx', 65536), f('sat', 'fx', 65536), f('vignette', 'fx', 0)/*/grade*//*fog*/, f('fogheight', 'fx', 0)/*/fog*//*dof*/, f('dof', 'fx', 0), f('dofrange', 'fx', 2 * 65536), f('dofblur', 'int', 6)/*/dof*/], '3d');
defineComponent('clip', '3D: play glTF animation NAME from tick FROM; speed<0 reverses. fade=S: blends a change over S s',
  [f('name', 'str'), f('speed', 'fx', 65536), f('from', 'int', 0), f('loop', 'int', 1)], '3d', ['drawing', 'standard']);
defineComponent('face', '3D character: turns rot (axis=y) to where vel goes, and sets clip: idle, run, or jump (a body off the ground)',
  [f('idle', 'str', 'idle'), f('run', 'str', 'run'), f('jump', 'str', 'jump')], '3d');
defineComponent('particles', 'dots from the box middle: rate a second, count on EVENT. angle 0 right, 90 down. to, grow: colour, size x at the end. image: FILE or sprite. add=1: light. hit: share kept off solids',
  [f('rate', 'int', 0), f('on', 'str', ''), f('count', 'int', 12), f('life', 'fx', 39322), f('speed', 'fx', 3 * 65536), f('angle', 'fx', 270 * 65536), f('spread', 'fx', 360 * 65536), f('gravity', 'fx', 0), f('size', 'fx', 9830), f('color', 'str', 'white'), f('to', 'str', ''), f('grow', 'fx', 65536), f('image', 'str', ''), f('add', 'int', 0), f('hit', 'fx', 0)], 'view');
defineComponent('anim', 'the sprite image is FRAMES pictures side by side (cols to a row), shown in turn. idle=N: the first N while still, the rest while moving. face: 1 right, -1 left (drawn mirrored); the engine sets it from vel x. clips play from: guide view',
  [f('frames', 'int'), f('fps', 'int', 8), f('idle', 'int', 0), f('face', 'int', 1), f('cols', 'int', 0), f('clips', 'str', ''), f('play', 'str', ''), f('from', 'int', 0)], 'view');
defineComponent('label', 'text above the entity; _ is a space. 3D: it faces the camera; flat=1: written on its box', [f('text', 'str'), f('color', 'str', 'white')/*sign*/, f('flat', 'int', 0)/*/sign*/], 'sign');
defineComponent('tally', 'a number that counts: n changes by `by` each time the event is emitted (a score; n=3 by=-1: lives). A label on the same entity shows n where it has %. then=EVENT: emitted when n reaches hit (lives at 0: then=dead)',
  [f('event', 'str'), f('n', 'int', 0), f('by', 'int', 1), f('hit', 'int', 0), f('then', 'str', '')], 'levels');
/*rules*/
defineComponent('timer', 'counts seconds down, then emits event and does action (as trigger). loop=1: again and again. A label on the same entity shows the seconds left where it has %. left (ticks) is set by the engine; on=0 holds it',
  [f('seconds', 'fx'), f('event', 'str'), f('action', 'str', 'none'), f('loop', 'int', 0), f('left', 'int', -1), f('on', 'int', 1)], 'rules');
defineComponent('when', 'does action each time event is emitted, by anything: a trigger, a button, a timer, a tally, a script. action as trigger, also emit:EVENT and reset:REF',
  [f('event', 'str'), f('action', 'str')], 'rules');
/*/rules*/
defineComponent('keep', 'what: component names joined by commas. When a load: opens this scene, this entity takes them from the entity of the same name in the scene that was left, if that one keeps them too',
  [f('what', 'str')], 'levels');
defineComponent('sound', 'on: EVENT:FILE pairs, the file plays when the event is emitted; after FILE: @VOL ^PITCH ~SPREAD #BUS, ! from where the entity is. music loops. vol, mvol: 0..1. tracks: EVENT:FILE (or -) changes the music; fade: seconds. buses: NAME:VOL. Browser only, never state the game reads',
  [f('on', 'str', ''), f('music', 'str', ''), f('vol', 'fx', 65536), f('mvol', 'fx', 32768), f('tracks', 'str', ''), f('fade', 'fx', 0), f('buses', 'str', '')], 'audio');
defineComponent('button', 'a click or tap on its box, or pressing `key`, emits event and does action (as trigger: despawn-self, despawn:REF, load:FILE). key: an action (a b enter ...) or a key (c, escape, 1, ...). Its label is drawn inside the box. In 3D it needs pin',
  [f('event', 'str'), f('action', 'str', 'none'), f('key', 'str', '')], 'ui');
/*net*/defineComponent('for', 'in a network game: a control or a label (or a grid with all in it) only player N sees, and only N\'s taps, typing and key= reach', [f('player', 'int')], 'net');
/** The player an entity is `for`, itself or by the grid it is in; 0: everyone. */
export const whose = (w: World, id: number): number => {
  for (let i: number | undefined = id, n = 0; i !== undefined && n < 9; i = w.ids.get(w.get(i, 'in')?.grid as string), n++) if (w.has(i, 'for')) return w.get(i, 'for')!.player as number;
  return 0;
};/*/net*/
// Only a game with the part `pause` carries it (src/build.ts, MARKED; the step, the scene text and the player are marked too).
/*pause*/defineComponent('menu', 'drawn, and its button heard, only while the game is paused (actions pause, resume)', [], 'platform');/*/pause*/
defineComponent('pin', 'drawn at a place on the screen instead of at pos (2D, and over a 3D view: the score, a menu). where: top-left top top-right left center right bottom-left bottom bottom-right, pos edge (guide sign). dx dy: offset; 1 = a twelfth of the shorter side of the view',
  [f('where', 'str', 'center'), f('dx', 'fx', 0), f('dy', 'fx', 0)], 'ui');
defineComponent('camera', '2D view: follows this entity, shows w x h units, drawn only. limit=1: kept in the level (or L,T,R,B)', [f('w', 'fx'), f('h', 'fx')/*limit*/, f('limit', 'str', '')/*/limit*/], 'view');
// Only a game with the part `shaders` carries it (src/build.ts, MARKED; its files are read by src/shadertext.ts, drawn by web/shader2.ts and web/shader3.ts).
/*shaders*/defineComponent('shader', 'draws the entity by FILE.gdshader. set: its uniforms, NAME:VALUE;... (X,Y #rrggbb FILE.png). amount: its `uniform float amount`, for tweens. grow: units of room round the box (2D). No box: the whole view, or the sky',
  [f('file', 'str'), f('set', 'str', ''), f('amount', 'fx', 65536), f('grow', 'fx', 0)], 'shader');/*/shaders*/

/** The engine's own definitions, as they were before any script ran: a script that defines a component of the
 *  same name (an old game's `car`) replaces it, and the engine's systems for that name then leave it to the script. */
export const BUILTIN = new Map(registry);

/*play*/
/** Whether the ids come in rising order (a loop, not `every`: a search asks this many times a tick, and a callback is an object each time). */
function rising(ids: number[]): boolean {
  for (let i = 1; i < ids.length; i++) if (!(ids[i - 1] < ids[i])) return false;
  return true;
}
/*/play*/

/** A scene's prefabs: each one's component lines, as words. */
export type Prefabs = Map<string, { tok: string[]; line: number }[]>;

/** What an entity can be called. */
export const NAME = /^[A-Za-z_][\w-]*$/;
/*play*/
/** What to write instead of a name no entity can have. */
function misnamed(name: string | null | undefined): string {
  if (!name) return "a new entity needs a name: w.spawn('shot' + w.tick)";
  const near = `${name}`.replace(/[^\w-]+/g, '_').replace(/^_+(?=[A-Za-z])|(?<=\w)_+$/g, '').replace(/^(?=[\d-])/, 'n');
  return `'${name}' cannot name an entity (letters, digits, _ or -, no digit first), its state could not be saved: write '${near}'`;
}
/*/play*/

/** What `world substeps=` goes up to. */
export const MOST_SUBSTEPS = 16;
export class World {
  tick = 0;
  hz = 60;
  /** How many steps a physics backend makes of a tick: more, and stacks sink less and joints open less, for its time. */
  substeps = 4;
  /** How many play at once; above 1 the game can be played over a network (src/net.ts). */
  players = 1;
  gx = 0;
  gy = 0;
  gz = 0;
  /** index = entity id; null once despawned */
  names: (string | null)[] = [];
  ids = new Map<string, number>();
  /** One table per component (src/store.ts): it answers as a Map from entity id to the component. */
  comps = new Map<string, Table>();
  /** Counts the changes to who has which component, so an answer to a query can be kept until
   *  one. Whoever replaces `comps` or writes to its maps directly raises it, and so does whoever
   *  moves a thing from outside a step (`set`): the solid and trigger indexes look again only at what
   *  a step moves by itself while this stays the same and no script runs. Not state. */
  version = 0;
  pressed = new Set<string>();
  /** Where the mouse pointer last was, in world units as fx (2D view), or null before it moved. Input: saved and hashed once set. */
  pointer: { x: number; y: number } | null = null;
  /** "triggerName:otherName" pairs currently overlapping */
  overlaps = new Set<string>();
  events: GameEvent[] = [];
  /** Pairs a trigger caught in the last step, with their tags. Lives one step and is not state: it lets
   *  an expect see a contact whose trigger removed one side in the same step. */
  met: { a: string; at: string; b: string; bt: string }[] = [];
  /** PRNG state; part of the saved and hashed state */
  seed = 0;
  /** The scene as this run began, as text, once a rule can put things back to it (`reset:`);
   *  '' when none can, undefined until the first step decides. State: saved and hashed. */
  origin: string | undefined = undefined;
  /*pause*//** 1 while the game is paused (the actions pause and resume): only buttons, `when` and tallies answer. State: saved and hashed once set. */
  paused = 0;/*/pause*/
  /** Name of the rigid-body backend the scene asked for, or '' */
  physics = '';
  /** The backend's side of this world while it runs (see physics.ts); not part of the saved text */
  link: unknown = undefined;
  /** script systems: `pre` run before physics, `post` after triggers */
  pre: System[] = [];
  post: System[] = [];

  /** Is an input action currently held, by player 1 or the one given? */
  on(action: string, player = 1): boolean {
    return this.pressed.has(player === 1 ? action : `${player}:${action}`);
  }

  /** Deterministic random uint32 (xorshift32). The only randomness scripts may use. */
  rand(): number {
    let s = this.seed || 0x9e3779b9;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.seed = s | 0;
    return s >>> 0;
  }

  emit(name: string, a = '', b = ''): void {
    this.events.push({ tick: this.tick, name, a, b });
  }

  /*make*//** The scene's prefabs, for `spawn`. They are the scene's file, not state: not in a hash. */
  prefabs?: Prefabs;
  /** Puts a prefab's components on an entity a script made. Set by src/scene.ts, which reads component lines. */
  static take?: (w: World, id: number, name: string, lines: { tok: string[]; line: number }[]) => void;/*/make*/

  /*ray*//**
   * For scripts: the nearest thing that blocks between two places (an entity's id: its middle; or [x, y, z] in fixed-point), or
   * null. Solids, solid tiles and rigid bodies block. `pass` lists what it goes through and `also` what it meets besides (names
   * and #tags, as in a `pass` component). Not met: the two entities, what the first goes through itself, a thing the ray begins in.
   */
  ray(from: number | number[], to: number | number[], how?: { pass?: string; also?: string }): Hit | null { return World.cast!(this, from, to, how); }
  /** Set by src/ray.ts. */
  static cast?: (w: World, from: unknown, to: unknown, how?: { pass?: string; also?: string }) => Hit | null;/*/ray*/

  /**
   * A new entity, for scripts. A prefab's name: it has the prefab's components, and is named as the prefab, or
   * coin2, coin3 and so on (the first that is free). Any other name: it has none, and the name must be free.
   */
  spawn(name: string): number {
    /*make*/const from = this.prefabs?.get(name);
    if (from) {
      let free = name;
      for (let n = 2; this.ids.has(free); n++) free = name + n;
      const id = this.born(free);
      World.take!(this, id, name, from);
      return id;
    }/*/make*/
    return this.born(name);
  }

  /** A new entity with nothing on it, whatever its name: what the engine itself makes. */
  born(name: string): number {
    // (Any other name makes a state whose text cannot be read back, and none at all one that is in no text and no hash.)
    /*play*/if (!NAME.test(name ?? '')) throw new Error(misnamed(name));
    if (this.ids.has(name)) throw new Error(`duplicate entity '${name}'`);/*/play*/
    if (this.ids.has(name) || !NAME.test(name ?? '')) throw new Error(name);   // a built game's, as few bytes as it can
    const id = this.names.length;
    this.names.push(name);
    this.ids.set(name, id);
    return id;
  }

  despawn(id: number): void {
    const n = this.names[id];
    if (n == null) return;
    this.names[id] = null;
    this.ids.delete(n);
    for (const m of this.comps.values()) m.delete(id);
    this.version++;
    /*exit*/const from: number[] = [];/*/exit*/
    for (const k of [...this.overlaps]) {
      const pair = k.split(':');
      if (!pair.includes(n)) continue;
      this.overlaps.delete(k);
      /*exit*/if (pair[1] === n) from.push(this.ids.get(pair[0]) ?? id);/*/exit*/
    }
    // What is gone has left every trigger it was in (one that is gone itself says nothing), lowest id first.
    /*exit*/for (const t of from.sort((a, b) => a - b)) { const e = this.get(t, 'trigger')?.exit; if (e) this.emit(e as string, this.names[t]!, n); }/*/exit*/
  }

  /** Puts a component on an entity: the fields of `data` are copied in. What comes back is the component as the world holds it. */
  add(id: number, comp: string, data: Comp): Comp {
    let m = this.comps.get(comp);
    if (!m) this.comps.set(comp, (m = new Table(comp)));
    if (tableOf(data) === m && rowOf(data) === m.at(id)) return data;
    // A component put in the place of another is a change too: a kept answer holds the old one.
    this.version++;
    return m.write(id, data) as Comp;
  }

  /** Take a component off an entity. */
  drop(id: number, comp: string): void {
    if (this.comps.get(comp)?.delete(id)) this.version++;
  }

  get(id: number, comp: string): Comp | undefined {
    return this.comps.get(comp)?.get(id);
  }

  /** A copy of a component, as a plain object: `get` hands out the component itself, whose fields `{ ...c }` does not copy (src/store.ts). */
  read(id: number, comp: string): Comp | undefined {
    return this.comps.get(comp)?.plain(id) as Comp | undefined;
  }

  has(id: number, comp: string): boolean {
    return this.comps.get(comp)?.has(id) ?? false;
  }

  /** Entity ids having all listed components, ascending (deterministic order). */
  query(...cs: string[]): number[] {
    const first = this.comps.get(cs[0]);
    if (!first) return [];
    const out: number[] = [], rest: Table[] = [];
    for (let i = 1; i < cs.length; i++) { const t = this.comps.get(cs[i]); if (!t) return []; rest.push(t); }
    for (let r = 0; r < first.n; r++) {
      const id = first.ids[r];
      if (id < 0) continue;
      let all = true;
      for (let i = 0; all && i < rest.length; i++) all = rest[i].has(id);
      if (all) out.push(id);
    }
    // The tools (a search asks on every tick of every run it tries) skip the sort when the ids came
    // in order, as they mostly do. A built game sorts every time, and carries fewer bytes.
    /*play*/if (rising(out)) return out;/*/play*/
    return out.sort((a, b) => a - b);
  }

  /** Resolve an entity name or #tag to ids. */
  match(ref: string): number[] {
    if (ref.startsWith('#')) {
      const t = ref.slice(1), out: number[] = [];
      const tags = this.comps.get('tag'), names = tags?.cols[tags.schema.at.get('name')!];
      if (tags && names) for (let r = 0; r < tags.n; r++) if (names[r] === t && tags.ids[r] >= 0) out.push(tags.ids[r]);
      /*play*/if (rising(out)) return out;/*/play*/
      return out.sort((a, b) => a - b);
    }
    const id = this.ids.get(ref);
    return id === undefined ? [] : [id];
  }
}
