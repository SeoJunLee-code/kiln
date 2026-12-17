// Reference images: what each example looks like, compared with a tolerance.
//
// Pixels differ across GPUs, drivers and shader compilers, so the comparison is made
// in one place only: Linux CI, where the browser draws in software. There a picture
// that drifts from its reference fails the build. Anywhere else this script only
// checks that every scene draws something, and reports the distance for information.
//
//   node scripts/images.ts           compare (enforced on the reference environment)
//   node scripts/images.ts --write   replace the references with what was just drawn
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../src/chrome.ts';
import { GPU_SWITCHES, look } from '../src/look.ts';
import { compare, decodePng, summarize } from '../src/png.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REFERENCES = join(ROOT, 'tests', 'images');
const ACTUAL = join(ROOT, 'out', 'images');

// Scene, the tick of its recorded run at which the picture is taken, and for 3D scenes
// the renderer. Both renderers are held to the same reference picture, which was drawn
// by WebGL2: WebGPU has to match it wherever the scene uses nothing WebGL2 lacks.
// A scene that does (glTF, the WebGPU-only passes) is marked 'own': WebGPU alone draws it and
// it has its own reference, NAME.webgpu.png. A Standard scene WebGL2 draws as well (turning
// in 3D, since 2026-12-16) is 'own' in both: WebGL2 is held to its own NAME.png and, as across
// renderers, to WebGPU's picture too.
const CASES: [scene: string, tick: number, renderer?: string, own?: 'own'][] = [
  ['maze', 0], ['cave', 60], ['dungeon', 0], ['platformer', 90], ['level1', 0], ['title', 0],
  ['sokoban', 120], ['quest', 200], ['windmill', 100], ['garden', 60], ['stroll', 150], ['marbles', 100],
  ['slope', 150], ['bounce', 90], ['ferry', 540], ['alley', 330], ['turnstile', 75],
  ['ramp3d', 330, 'webgl2'], ['ramp3d', 330, 'webgpu'],
  ['roll3d', 90, 'webgpu', 'own'],
  ['arena3d', 120, 'webgl2'], ['arena3d', 120, 'webgpu'], ['crypt3d', 60, 'webgl2'], ['crypt3d', 60, 'webgpu'],
  ['mist3d', 130, 'webgl2'], ['mist3d', 130, 'webgpu'],
  ['orrery3d', 100, 'webgpu', 'own'], ['orrery3d', 100, 'webgl2', 'own'], ['crane3d', 120, 'webgpu', 'own'], ['crane3d', 120, 'webgl2', 'own'], ['gallery3d', 10, 'webgpu', 'own'], ['tumble3d', 70, 'webgpu', 'own'], ['rig3d', 15, 'webgpu', 'own'], ['rig3d', 46, 'webgpu', 'own'], ['reach3d', 20, 'webgpu', 'own'], ['reach3d', 240, 'webgpu', 'own'], ['lamps3d', 90, 'webgpu', 'own'],
  ['mill3d', 70, 'webgpu', 'own'], ['glow3d', 90, 'webgpu', 'own'], ['nook3d', 40, 'webgpu', 'own'], ['fence3d', 40, 'webgpu', 'own'],
  ['avenue3d', 40, 'webgpu', 'own'], ['lanterns3d', 90, 'webgpu', 'own'], ['orchard3d', 90, 'webgpu', 'own'], ['boulders3d', 60, 'webgpu', 'own'], ['depot3d', 20, 'webgpu', 'own'],
];
// Khronos's glTF sample models (tests/gltf-samples), each drawn alone by `look MODEL` in WebGPU,
// each with its own reference in tests/images/gltf. A model with an animation is drawn a quarter
// second in (tick 15), where it has moved from its rest pose and is still inside the frame.
const SAMPLES = join(ROOT, 'tests', 'gltf-samples');
const MODELS = readdirSync(SAMPLES).filter((f) => /\.(gltf|glb)$/.test(f)).sort();
const MOVING = new Set(['AnimatedMorphCube.glb', 'AnimatedTriangle.gltf', 'InterpolationTest.glb', 'SimpleMorph.gltf', 'SimpleSkin.gltf']);
// The test games of optional parts (tests/parts/NAME/NAME.kiln) that draw what only WebGPU has, each with its own reference in tests/images/parts.
const PART_CASES: [part: string, tick: number][] = [['dof', 30], ['fog', 30], ['gltfx', 30], ['grade', 30], ['shade', 30], ['spot', 30]];

// A pixel counts as changed when a channel moves by more than 8 of 255. A picture fails
// when more than 0.2% of its pixels changed; across renderers, where edges are
// smoothed slightly differently, 0.5%.
const CHANNEL = 8, SHARE = 0.002, SHARE_ACROSS = 0.005;

const write = process.argv.includes('--write');
const reference = process.platform === 'linux' && !!process.env.CI;
mkdirSync(ACTUAL, { recursive: true });
mkdirSync(join(REFERENCES, 'gltf'), { recursive: true });
mkdirSync(join(ACTUAL, 'gltf'), { recursive: true });
mkdirSync(join(REFERENCES, 'parts'), { recursive: true });
mkdirSync(join(ACTUAL, 'parts'), { recursive: true });

const browser = await launch({ args: GPU_SWITCHES });
let failed = 0;
try {
  const cases = [
    ...CASES.map(([scene, tick, renderer, own]) => ({ file: join(ROOT, 'examples', `${scene}.kiln`), name: `${scene}@${tick}.png`, tick, renderer, own, input: join(ROOT, 'examples', `${scene}.input`) })),
    ...PART_CASES.map(([part, tick]) => ({ file: join(ROOT, 'tests', 'parts', part, `${part}.kiln`), name: `parts/${part}@${tick}.png`, tick, renderer: 'webgpu', own: 'own' as const, input: undefined })),
    ...MODELS.map((m) => { const tick = MOVING.has(m) ? 15 : 0; return { file: join(SAMPLES, m), name: `gltf/${m.replace(/\.\w+$/, '')}@${tick}.png`, tick, renderer: 'webgpu', own: 'own' as const, input: undefined }; }),
  ];
  for (const { file, name, tick, renderer, own, input } of cases) {
    const seen = await look(file, { tick, inputFile: input, browser, closePage: true, query: renderer && `renderer=${renderer}` });
    const drawn = renderer === 'webgpu' ? name.replace('.png', '.webgpu.png') : name, ref = join(REFERENCES, own ? drawn : name);
    const writes = write && (own || renderer !== 'webgpu');
    writeFileSync(join(ACTUAL, drawn), seen.png);
    const problems: string[] = [];
    if (!summarize(seen.picture).box) problems.push('the frame is blank');
    if (seen.errors.length) problems.push(`page error: ${seen.errors[0].split('\n')[0]}`);
    if (reference && renderer && seen.renderer !== renderer) problems.push(`asked for ${renderer}, got ${seen.renderer}`);
    let distance = 'no reference';
    if (writes) writeFileSync(ref, seen.png);
    else if (existsSync(ref)) {
      const d = compare(decodePng(readFileSync(ref)), seen.picture, CHANNEL);
      distance = d.sameSize ? `changed=${(d.changed * 100).toFixed(3)}% worst=${d.worst}` : 'size differs';
      if (reference && (!d.sameSize || d.changed > (renderer === 'webgpu' && !own ? SHARE_ACROSS : SHARE))) problems.push(`differs from its reference (${distance})`);
    } else if (reference) problems.push('has no reference image');
    const theirs = join(REFERENCES, name.replace('.png', '.webgpu.png'));
    if (renderer === 'webgl2' && own && existsSync(theirs)) {
      const d = compare(decodePng(readFileSync(theirs)), seen.picture, CHANNEL);
      distance += ` webgpu's: ${d.sameSize ? `changed=${(d.changed * 100).toFixed(3)}%` : 'size differs'}`;
      if (reference && (!d.sameSize || d.changed > SHARE_ACROSS)) problems.push(`differs from WebGPU's picture (${distance})`);
    }
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${drawn} renderer=${seen.renderer} ${writes ? 'written' : distance}${problems.length ? ` -- ${problems.join('; ')}` : ''}`);
    if (problems.length) failed++;
  }
} finally {
  await browser.close();
}
console.log(reference ? `reference environment: ${failed} failed` : `not the reference environment (Linux CI): differences are reported, not enforced; ${failed} failed`);
process.exit(failed ? 1 : 0);
