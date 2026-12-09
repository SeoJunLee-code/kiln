// kiln import (docs/IMPORT.md): a small Godot 4 project written by hand for these tests
// (tests/fixtures/import/godot2d) becomes a Kiln game that passes check, says what it did with
// every node, keeps every script's source for the port, and comes out the same every time.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { importProject } from '../src/import/index.ts';
import { bytesOf, isCall, parseResource } from '../src/import/variant.ts';
import { decodePng } from '../src/png.ts';

const SRC = fileURLToPath(new URL('./fixtures/import/godot2d', import.meta.url));
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const temp = (): string => mkdtempSync(join(tmpdir(), 'kiln-import-'));

test('import variant: constructors, Object, multi-line dictionaries, base64 bytes, names', () => {
  const r = parseResource(`; comment
config_version=5
[node name="A" type="Node2D" parent="." groups=["x", "y"]]
position = Vector2(1.5, -2e+01)
d = {
"events": [Object(InputEventKey,"keycode":4194319,"pressed":false)
, Object(InputEventKey,"physical_keycode":65)]
}
n = &"jump"
b = PackedByteArray("AAEC")
c = PackedByteArray(3, 4)
f = -inf
s = "a \\"q\\" \\u00e9\\n"
`);
  assert.equal(r.head.get('config_version'), 5);
  const s = r.sections[0];
  assert.deepEqual(s.attrs.groups, ['x', 'y']);
  assert.deepEqual(s.props.get('position'), { call: 'Vector2', args: [1.5, -20] });
  const events = (s.props.get('d') as Record<string, unknown>).events as unknown[];
  assert.equal(events.length, 2);
  assert.ok(isCall(events[0] as never, 'Object'));
  assert.deepEqual((events[0] as { args: unknown[] }).args, ['InputEventKey', { keycode: 4194319, pressed: false }]);
  assert.equal(s.props.get('n'), 'jump');
  assert.deepEqual([...bytesOf(s.props.get('b'))!], [0, 1, 2]);
  assert.deepEqual([...bytesOf(s.props.get('c'))!], [3, 4]);
  assert.equal(s.props.get('f'), -Infinity);
  assert.equal(s.props.get('s'), 'a "q" é\n');
  assert.throws(() => parseResource('[node name="A"\nposition = Vector2(1,'), /resource:\d+: /);
});

test('import godot: the game passes check, every scene and script is there, and it runs', async () => {
  const out = temp();
  try {
    const r = await importProject(SRC, out);
    assert.equal(r.check.code, 0, r.check.text);
    // The only warning is the one every new scene has: nothing says yet what winning is.
    assert.deepEqual([...r.check.text.matchAll(/ W (K\d+)/g)].map((m) => m[1]).filter((c) => c !== 'K300'), []);
    assert.deepEqual(readdirSync(out).sort(), ['IMPORT.md', 'coin.kiln', 'coin.svg', 'coin.ts', 'hero.svg', 'main.kiln', 'old.kiln', 'player.kiln', 'player.ts', 'tiles_0_0.png', 'tiles_1_0.png']);
    assert.equal(r.project.main, 'main');
    const main = readFileSync(join(out, 'main.kiln'), 'utf8');
    // The player: its collision box (12x24 px about (48,180)) in cells, the camera of its child, its group.
    assert.match(main, /entity Player\n  pos 2\.625 10\.5\n  box 0\.75 1\.5\n  vel\n  sprite image=hero\.svg\n  camera 10 7\.5\n  tag player\n/);
    // An instance under a moved Node2D: Level at x=100, the coin at (20,176), radius 8.
    assert.match(main, /entity Coin\n  pos 7 10\.5\n  box 1 1\n  round\n  trigger Player _on_body_entered\n/);
    // Two shapes on one static body: two solids. A turned rectangle: a poly.
    assert.match(main, /entity Platform_2\n  pos 13\.5 6\.75\n  box 4 0\.5\n  solid/);
    assert.match(main, /entity Tilted\n  pos 4\.0034 5\.2409\n  box 3\.9931 1\.5182\n  poly 0\.1294,0,3\.9931,1\.0353,3\.8637,1\.5182,0,0\.483\n  solid/);
    assert.match(main, /entity Ramp\n  pos 16 10\n  box 2 2\n  poly 0,2,2,0,2,2\n  solid/);
    // TileMapLayer (4.3 bytes): solid bricks '#', grass that does not block.
    assert.match(main, /entity Ground\n  pos 0 6\n  tiles paint=#:tiles_0_0\.png,\+:tiles_1_0\.png\n(    #\.{18}#\n){5}    #\.\.\.\+\+\.{5}\+\.{7}#\n    #{20}\n/);
    const old = readFileSync(join(out, 'old.kiln'), 'utf8');
    // TileMap (4.0-4.2 layer ints) from an external .tres, under a moved node; a RigidBody2D falls.
    assert.match(old, /world gravity=0,50\n/);
    assert.match(old, /entity Map\n  pos 2 2\n  tiles paint=#:tiles_0_0\.png,\+:tiles_1_0\.png\n    \.\.\+\.\.\n    #####\n/);
    assert.match(old, /entity Crate\n  pos 3\.625 0\.375\n  box 0\.75 1\.25\n  vel\n  body\n/);
    assert.match(old, /entity Spinner\n  pos 1\.5 1\.5\n  box 1 1\n  sprite image=coin\.svg\n  rot 45\n/);
    // Each tile is cut out of its atlas.
    const brick = decodePng(readFileSync(join(out, 'tiles_0_0.png')));
    const atlas = decodePng(readFileSync(join(SRC, 'tiles.png')));
    assert.equal(brick.width, 16);
    assert.equal(brick.height, 16);
    for (let y = 0; y < 16; y++) assert.deepEqual([...brick.rgba.subarray(y * 64, y * 64 + 64)], [...atlas.rgba.subarray(y * 128, y * 128 + 64)]);
    // The same project gives the same scenes, byte for byte.
    const digest = createHash('sha256');
    for (const f of ['coin.kiln', 'main.kiln', 'old.kiln', 'player.kiln', 'coin.ts', 'player.ts']) digest.update(readFileSync(join(out, f)));
    const again = temp();
    try {
      await importProject(SRC, again);
      const d2 = createHash('sha256');
      for (const f of ['coin.kiln', 'main.kiln', 'old.kiln', 'player.kiln', 'coin.ts', 'player.ts']) d2.update(readFileSync(join(again, f)));
      assert.equal(d2.digest('hex'), digest.digest('hex'));
    } finally { rmSync(again, { recursive: true, force: true }); }
    // It runs: the crate falls onto the bricks of the old map.
    const run = await command('run', { file: join(out, 'old.kiln'), ticks: 120, watch: 'Crate.pos.y' });
    assert.equal(run.code, 0, run.text);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('import godot: nothing is dropped quietly', async () => {
  const out = temp();
  try {
    const r = await importProject(SRC, out);
    const notes = r.project.scenes.flatMap((s) => s.notes.map((n) => ({ ...n, scene: s.name })));
    const find = (node: string, what: string) => notes.find((n) => n.node === node && n.what === what);
    assert.equal(find('Main/Blink', 'AnimationPlayer')?.status, 'lost');
    assert.equal(find('Old/Music', 'AudioStreamPlayer')?.status, 'lost');
    assert.equal(find('Old/Crate', 'mass')?.status, 'lost');
    assert.equal(find('Old/Crate', 'RigidBody2D')?.status, 'close');
    assert.equal(find('Main/Player/Camera2D', 'position_smoothing_enabled')?.status, 'lost');
    assert.equal(find('Main/Player/Sprite2D', 'Sprite2D')?.status, 'close');
    assert.equal(find('Main/Title', 'Label')?.status, 'close');
    assert.equal(find('Old/Map', 'tile 0:0')?.status, 'close'); // a half-cell collision polygon
    assert.equal(find('Main/Player', 'speed')?.why, 'kept in player.ts for the port');
    assert.equal(find('Main/Player', 'script')?.status, 'lost');
    // In coin.tscn alone there is no player to watch: one note, not two.
    assert.deepEqual(notes.filter((n) => n.scene === 'coin' && n.what === 'Area2D').map((n) => n.status), ['lost']);
    // Input actions: the closest Kiln action, or none.
    assert.deepEqual(r.project.inputs.map((i) => `${i.name}:${i.keys.join('+')}:${i.kiln}:${i.status}`),
      ['move_left:A+Left:left:moved', 'move_right:D:right:moved', 'jump:Space:up:close', 'dash:X:b:close', 'screenshot:P:none:lost']);
    // The stub: does nothing, says where it was attached, what was set and connected, keeps the source.
    const stub = readFileSync(join(out, 'player.ts'), 'utf8');
    assert.match(stub, /^\/\/ TODO port: res:\/\/player\.gd \(GDScript\)/);
    assert.match(stub, /\/\/   Main\/Player: speed = 150\n/);
    assert.match(stub, /\/\/   Main\/Level\/Coin\.collected -> Main\/Player\._on_coin_collected\(\)\n/);
    assert.match(stub, /jump -> w\.on\('up'\)/);
    assert.ok(stub.includes(readFileSync(join(SRC, 'player.gd'), 'utf8').replaceAll('*/', '*\\/')));
    assert.match(readFileSync(join(out, 'main.kiln'), 'utf8'), /^use \.\/player\.ts   # TODO port res:\/\/player\.gd$/m);
    assert.match(readFileSync(join(out, 'IMPORT.md'), 'utf8'), /not moved +Main\/Blink +AnimationPlayer: no keyframe animation/);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('import CLI: report, --json, and what it refuses', () => {
  const out = temp();
  const cli = (...args: string[]): { code: number; text: string } => {
    try { return { code: 0, text: execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8' }) }; } catch (e) {
      const x = e as { status: number; stdout: string };
      return { code: x.status, text: x.stdout };
    }
  };
  try {
    const t = cli('import', SRC, '--out', out);
    assert.equal(t.code, 0, t.text);
    assert.match(t.text, /\nok imported 4 scene\(s\) from godot into .*: \d+ moved, \d+ close, \d+ not moved, 2 script\(s\) to port/);
    assert.doesNotMatch(t.text, /^ {2}moved /m); // the short report leaves out what moved as it was
    const j = JSON.parse(cli('import', SRC, '--out', out, '--json').text);
    assert.equal(j.ok, true);
    assert.deepEqual(j.scenes.map((s: { file: string }) => s.file), ['coin.kiln', 'main.kiln', 'old.kiln', 'player.kiln']);
    assert.ok(j.scenes[1].notes.some((n: { node: string; status: string }) => n.node === 'Main/Blink' && n.status === 'lost'));
    assert.match(cli('import', SRC).text, /^E K002 import needs --out DIR/);
    assert.match(cli('import', out, '--out', out).text, /^E K004 no engine found in /);
    // Godot 3: refused with what to do.
    const g3 = temp();
    try {
      mkdirSync(join(g3, 'p'));
      writeFileSync(join(g3, 'p', 'project.godot'), 'config_version=4\n[application]\nconfig/name="old"\n');
      const r = cli('import', join(g3, 'p'), '--out', join(g3, 'o'));
      assert.equal(r.code, 2);
      assert.match(r.text, /E K004 a Godot 3 project .*open it in Godot 4/);
      // A scene that names a parent that is not there is an error with its line, not a crash.
      cpSync(SRC, join(g3, 'q'), { recursive: true });
      writeFileSync(join(g3, 'q', 'bad.tscn'), '[gd_scene format=3]\n\n[node name="R" type="Node2D"]\n\n[node name="X" type="Node2D" parent="Nope"]\n');
      assert.match(cli('import', join(g3, 'q'), '--out', join(g3, 'o2')).text, /E K004 res:\/\/bad\.tscn:5: node 'X' names parent 'Nope'/);
    } finally { rmSync(g3, { recursive: true, force: true }); }
  } finally { rmSync(out, { recursive: true, force: true }); }
});
