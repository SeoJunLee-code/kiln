// How many projects use each physics feature that Kiln does not have (features.ts says which): a project counts once, however often it does.
//   node bench/physversus/uses.ts DEMOS [--list]      DEMOS: a clone of godotengine/godot-demo-projects, at the commit the document names
// Read from the text of scripts and scenes, so what a project makes in some roundabout way is missed. A default is not written into a Godot scene:
// a property that stands there was set. The Godot games agents wrote (proof/ttvg) are counted beside them.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const demos = process.argv[2], list = process.argv.includes('--list'), root = fileURLToPath(new URL('../..', import.meta.url));
if (!demos) { console.log('usage: node bench/physversus/uses.ts DEMOS [--list]'); process.exit(2); }
interface Node { type: string; name: string; parent: string; body: string }
interface Project { name: string; text: string; nodes: Node[] }
/** Comments say what might be done, so they go. */
const code = (f: string, t: string): string => f.endsWith('.gd') ? t.replace(/(^|\s)#.*$/gm, '$1') : t;
function nodesOf(t: string): Node[] {
  return t.split(/^(?=\[)/m).flatMap((b) => {
    const head = b.slice(0, b.indexOf('\n') < 0 ? undefined : b.indexOf('\n')), at = (k: string): string => new RegExp(`[ \\[]${k}="([^"]*)"`).exec(head)?.[1] ?? '';
    return head.startsWith('[node ') ? [{ type: at('type'), name: at('name'), parent: at('parent'), body: b.slice(head.length) }] : [];
  });
}
function load(dir: string, name: string, files: string[]): Project {
  const p: Project = { name, text: '', nodes: [] };
  for (const f of files) {
    if (!/\.(gd|tscn|tres|godot)$/.test(f)) continue;
    const t = code(f, readFileSync(`${dir}/${f}`, 'utf8'));
    p.text += `${t}\n`;
    if (f.endsWith('.tscn')) p.nodes.push(...nodesOf(t).map((n) => ({ ...n, parent: `${f}:${n.parent}` })));
  }
  return p;
}
const has = (re: RegExp) => (p: Project): boolean => re.test(p.text);
const node = (type: RegExp, body = /^/) => (p: Project): boolean => p.nodes.some((n) => type.test(n.type) && body.test(n.body));
const any = (...fs: ((p: Project) => boolean)[]) => (p: Project): boolean => fs.some((f) => f(p));
const SETS: [string, (p: Project) => boolean][] = [
  ['rays and shapes cast', any(node(/^(RayCast|ShapeCast)[23]D$/), has(/\bintersect_ray\b|\bcast_motion\b|\b(RayCast|ShapeCast)[23]D\.new\(/))],
  ['what overlaps here, asked', has(/\bget_overlapping_(bodies|areas)\b|\bintersect_(shape|point)\b|\boverlaps_(body|area)\b/)],
  ['layers and masks', has(/\bcollision_(layer|mask) = (?!1$)|\bset_collision_(layer|mask)|\badd_collision_exception_with\b/m)],
  ['friction or bounce of the ground', any(node(/^(StaticBody|AnimatableBody)[23]D$/, /physics_material_override/), has(/^physics_layer_\d+\/physics_material/m))],
  ['a turn or an axis locked', has(/\block_rotation\s*=\s*true|\baxis_lock_\w+\s*=\s*true/)],
  ['told when it leaves an area', has(/\b(body|area)(_shape)?_exited\b/)],
  ['gravity of one body', has(/\bgravity_scale\b/)],
  ['one body held by two joints', (p) => {
    const by = new Map<string, number>();
    for (const n of p.nodes) if (/Joint[23]D$/.test(n.type)) for (const m of n.body.matchAll(/^node_[ab] = NodePath\("(?:\.\.\/)*([^"]*)"\)/gm)) { const k = `${n.parent}>${m[1]}`; by.set(k, (by.get(k) ?? 0) + 1); }
    return [...by.values()].some((c) => c > 1);
  }],
  ['an area with its own gravity or damping', has(/\b(gravity|linear_damp|angular_damp)_space_override\b/)],
  ['ground that carries by itself (conveyor)', has(/\bconstant_(linear|angular)_velocity\b/)],
  ['vehicle with sprung wheels', any(node(/^Vehicle(Body|Wheel)3D$/), has(/extends VehicleBody3D\b/))],
  ['cone or six-way joint', node(/^(ConeTwist|Generic6DOF)Joint3D$/)],
  ['ragdoll bones', any(node(/^PhysicalBone(Simulator)?[23]D$/), has(/\bphysical_bones_/))],
  ['soft body', any(node(/^SoftBody3D$/), has(/\bSoftBody3D\.new\(/))],
  ['centre of mass set', has(/\bcenter_of_mass(_mode)?\s*=/)],
  ['height map', has(/\bHeightMapShape3D\b/)],
  ['steepest floor set', has(/\bfloor_max_angle\s*=/)],
  ['own code in the solver step', has(/\b_integrate_forces\b|\bcustom_integrator\s*=\s*true/)],
  ['several shapes on one moving body', (p) => {
    const by = new Map<string, number>(), full = new Map<string, string>();
    for (const n of p.nodes) { const i = n.parent.indexOf(':'), f = n.parent.slice(0, i), up = n.parent.slice(i + 1); full.set(`${f}:${up === '' ? '.' : up === '.' ? n.name : `${up}/${n.name}`}`, n.type); if (/^Collision(Shape|Polygon)[23]D$/.test(n.type)) by.set(n.parent, (by.get(n.parent) ?? 0) + 1); }
    return [...by].some(([k, c]) => c > 1 && /^(Rigid|Character|Vehicle)Body[23]D$/.test(full.get(k) ?? ''));
  }],
  ['which way the touched face looks, or with whom', has(/\bget_slide_collision\b|\bget_last_slide_collision\b|= [\w.]*move_and_collide\b|\bget_(wall|floor)_normal\b|\bget_contact_\w+|\bis_on_(wall|ceiling)\b/)],
];
const physics = any(node(/^(Static|Animatable|Rigid|Character|Vehicle|Soft)Body[23]D$|^Area[23]D$/), has(/\bextends (Static|Animatable|Rigid|Character|Vehicle)Body[23]D\b|\bPhysicsServer[23]D\b|^physics_layer_0\//m));
const ls = (dir: string, ...a: string[]): string[] => execFileSync('git', ['-C', dir, 'ls-files', '-z', ...a], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);

const files = ls(demos), homes = files.filter((f) => /(^|\/)project\.godot$/.test(f)).map((f) => f.slice(0, -'project.godot'.length)).filter((h) => !h.startsWith('mono/')); // those are the same games again, in C#
const all = homes.map((h) => load(demos, h.slice(0, -1), files.filter((f) => f.startsWith(h)))), used = all.filter(physics);
// A project that is there to show or try physics itself says what physics can do, not what games need of it.
const SHOW = /physics|ragdoll|soft_body|rigidbody|kinematic|truck_town/, games = used.filter((p) => !SHOW.test(p.name));
const mine = ls(root, 'proof/ttvg'), runs = new Map<string, string[]>();
for (const f of mine) if (/\.(gd|tscn|godot)$/.test(f)) { const k = f.replace(/\/(run|game|src|tests|tools|t|judge[^/]*)\/.*$|\/[^/]*$/, ''); runs.set(k, [...(runs.get(k) ?? []), f]); }
const agents = [...runs].map(([k, fs]) => load(root, k, fs));
console.log(`demos ${all.length}, with physics ${used.length}, of them not about physics ${games.length}; Godot games agents wrote ${agents.length}, with physics ${agents.filter(physics).length}\n`);
console.log('| feature | demos not about physics | all demos with physics | agents\' Godot games |\n|---|---:|---:|---:|');
const rows = SETS.map(([k, f]) => ({ k, g: games.filter(f), u: used.filter(f), a: agents.filter(f) })).sort((x, y) => y.g.length - x.g.length || y.u.length - x.u.length);
for (const r of rows) console.log(`| ${r.k} | ${r.g.length} | ${r.u.length} | ${r.a.length} |`);
if (list) { console.log(`\nagents' with physics: ${agents.filter(physics).map((p) => p.name).join(', ')}\nabout physics: ${used.filter((p) => SHOW.test(p.name)).map((p) => p.name).join(', ')}\nnot: ${games.map((p) => p.name).join(', ')}`); for (const r of rows) console.log(`\n${r.k}: ${r.u.map((p) => (SHOW.test(p.name) ? `(${p.name})` : p.name)).join(', ') || '-'}`); }
