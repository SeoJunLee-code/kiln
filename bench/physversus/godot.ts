// One Godot run: makes a project of one scene with godot.gd in it (no setting but the engine, the tick rate and the threads is other than the
// default), runs it and prints what it wrote. By default with Godot's release build, what a finished game ships with (its export template): the
// download everybody knows is the editor, built with checks a game does not have. GODOT_EDITOR=1 runs that one.
//   node bench/physversus/godot.ts SCENE.txt flat|jolt|godot3 TICKS_A_SECOND [THREADS [server]]     THREADS: time the ticks; server: without nodes
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const [scene, engine, rate, threads, bare] = process.argv.slice(2), here = fileURLToPath(new URL('.', import.meta.url)), dir = `${here}.deps/godot`;
const project = `${dir}/${engine}-${rate}-${threads ?? 'all'}`, out = `${project}/out-${process.pid}.txt`;
mkdirSync(project, { recursive: true });
let changed = false;
const put = (name: string, text: string): void => { const f = `${project}/${name}`; if (!existsSync(f) || readFileSync(f, 'utf8') !== text) { writeFileSync(f, text); changed = true; } };
put('project.godot', `config_version=5\n\n[application]\n\nconfig/name="physversus"\nrun/main_scene="res://main.tscn"\n\n[physics]\n\ncommon/physics_ticks_per_second=${rate}\n${engine === 'flat' ? '' : `3d/physics_engine="${engine === 'jolt' ? 'Jolt Physics' : 'GodotPhysics3D'}"\n`}${threads ? `\n[threading]\n\nworker_pool/max_threads=${threads}\n` : ''}`);
put('main.tscn', '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://godot.gd" id="1"]\n\n[node name="Main" type="Node"]\nscript = ExtResource("1")\n');
put('godot.gd', readFileSync(`${here}godot.gd`, 'utf8'));
const editor = !!process.env.GODOT_EDITOR, tool = `${dir}/Godot_v4.8-stable_linux.x86_64`, game = `${project}/game`;
if (!editor && (changed || !existsSync(`${game}.pck`))) { // the release build takes a game only as a pack beside it, which the editor makes
  rmSync(`${game}.pck`, { force: true });
  put('export_presets.cfg', '[preset.0]\n\nname="Linux"\nplatform="Linux"\nrunnable=true\nexport_filter="all_resources"\nexport_path=""\n\n[preset.0.options]\n\n');
  const p = spawnSync(tool, ['--headless', '--path', project, '--export-pack', 'Linux', `${game}.pck`], { encoding: 'utf8', timeout: 60000 });
  if (!existsSync(`${game}.pck`)) { console.error(p.stdout + p.stderr); process.exit(1); }
  if (!existsSync(game)) linkSync(`${dir}/templates/linux_release.x86_64`, game);
}
const r = spawnSync(editor ? tool : game, ['--headless', '--fixed-fps', '60', ...(editor ? ['--path', project] : []), '--', scene, out, engine === 'flat' ? '2' : '3', ...(threads ? ['time', ...(bare ? ['server'] : [])] : [])], { encoding: 'utf8', cwd: project, timeout: 600000 });
if (r.status !== 0 || /ERROR/.test(r.stderr)) { console.error(r.stdout + r.stderr); process.exit(1); }
process.stdout.write(readFileSync(out, 'utf8'));
rmSync(out);
