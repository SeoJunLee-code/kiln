// Shaders a game writes (`shader FILE.gdshader`, the part `shaders`): src/shadertext.ts reads, checks and writes them out,
// web/shader2.ts draws them in 2D and web/shader3.ts in both 3D renderers. Held here: what is wrong is said with its line
// before anything runs; the three ways of drawing give one picture; no text goes on for ever; no hash moves; a shader that
// is wrong leaves the game running and says why; a game without one carries nothing of it.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { build } from '../src/build.ts';
import { launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';
import { decodePng } from '../src/png.ts';
import type { Picture } from '../src/png.ts';
import { run } from '../src/run.ts';
import { values } from '../src/shader.ts';
import { EFFECTS_GUIDE, SHADER_GUIDE } from '../src/shaderguide.ts';
import { MOST, compile } from '../src/shadertext.ts';
import { hash } from '../src/sim.ts';
import { shareLink } from '../src/share.ts';
import { host, listen, openSite } from './site.ts';

let browser: Browser;
before(async () => { browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { await browser?.close(); });

/** A game folder with these files; the first is its scene. */
const game = (files: Record<string, string>): string => { const d = mkdtempSync(join(tmpdir(), 'kiln-shader-')); for (const [f, t] of Object.entries(files)) writeFileSync(join(d, f), t); return join(d, Object.keys(files)[0]); };
interface Shot { pic: Picture; hash: string; errors: string[]; renderer: string }
const shot = async (file: string, renderer = '', tick = 20, size = [320, 240], on = browser): Promise<Shot> => {
  const p = await openPlayer(file, { browser: on, closePage: true, width: size[0], height: size[1], ...(renderer ? { query: `renderer=${renderer}` } : {}) });
  try {
    const r = await p.page.eval<{ png: string; hash: string; renderer: string }>(`(async () => { const hash = kiln.runTo(${tick}); return { ...await kiln.shot(), hash }; })()`);
    return { pic: decodePng(Buffer.from(r.png.slice(r.png.indexOf(',') + 1), 'base64')), hash: r.hash, renderer: r.renderer, errors: p.page.errors() };
  } finally { await p.close(); }
};
/** The share of pixels some channel of which is more than `by` apart. */
const apart = (a: Picture, b: Picture, by: number): number => {
  assert.deepEqual([a.width, a.height], [b.width, b.height]);
  let n = 0;
  for (let i = 0; i < a.rgba.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(a.rgba[i + k] - b.rgba[i + k]) > by)) n++;
  return n / (a.rgba.length / 4);
};
/** The share of pixels of `a` that are further than `by` from all there is in `b` within a pixel of there: an edge that two renderers smooth in their own way is not counted. */
const stray = (a: Picture, b: Picture, by: number): number => {
  let n = 0;
  for (let y = 1; y < a.height - 1; y++) for (let x = 1; x < a.width - 1; x++) for (const k of [0, 1, 2]) {
    const v = a.rgba[(y * a.width + x) * 4 + k];
    let lo = 255, hi = 0;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = b.rgba[((y + j) * a.width + x + i) * 4 + k]; if (q < lo) lo = q; if (q > hi) hi = q; }
    if (v < lo - by || v > hi + by) { n++; break; }
  }
  return n / (a.width * a.height);
};
const said = (text: string, head = 'shader_type canvas_item;\n'): string[] => compile(head + text, 'a').faults.map((f) => `${f.warn ? 'W' : 'E'}${f.line} ${f.msg}${f.hint ? ` | ${f.hint}` : ''}`);
const inside = (body: string): string[] => said(`void fragment() {\n${body}\n}`);

test('a wrong shader: every fault with its line and what to write', () => {
  const cases: [string, RegExp][] = [
    ['COLOR.rgb = texture(TEXTURE, UV);', /^E3 what COLOR\.xyz is given is vec4, and vec3 is wanted \| take a part of it: \.xyz$/],
    ['COLR = vec4(1.0);', /^E3 'COLR' is not known here \| did you mean 'COLOR'\?$/],
    ['float x = 1 / 2;', /^E3 1 \/ 2 is 0 in whole numbers \| write 1\.0 \/ 2\.0$/],
    ['int i = 2; float x = i * 0.5;', /^E3 int \* float does not go \| write float\(\.\.\.\) around the left side$/],
    ['while (true) { COLOR.r = 0.0; }', /^E3 there is no while here \| for \(int i = 0;/],
    ['for (int i = 0; i > -1; i++) { }', /^E3 this for runs over 4096 times, or never ends/],
    ['for (float x = 0.0; x < UV.x; x += 0.1) { }', /^E3 where a for ends is to be constant/],
    ['for (int i = 0; i < 9; i++) { i = 0; }', /^E3 'i' is what the for counts/],
    ['UV.x = 1.0;', /^E3 UV cannot be written in fragment\(\) \| fragment\(\) writes COLOR$/],
    ['ALBEDO = vec3(1.0);', /^E3 'ALBEDO' is not known here \| ALBEDO belongs to shader_type spatial$/],
    ['COLOR = vec4(lerp(0.0, 1.0, UV.x));', /^E3 there is no function 'lerp' \| here it is mix$/],
    ['float x = fragCoord.x;', /^E3 'fragCoord' is not known here \| (did you mean 'FRAGCOORD'\?|here it is FRAGCOORD\.xy)$/],
    ['COLOR.r = smothstep(0.0, 1.0, UV.x)', /^E3 there is no function 'smothstep' \| did you mean 'smoothstep'\?$/],
    ['float x = 1.0\nCOLOR.r = x;', /^E3 ';' is missing before 'COLOR'$/],
    ['if (UV.x) COLOR.r = 0.0;', /^E3 if \( \) holds float, and bool is wanted \| write x > 0\.0$/],
    ['vec2 v = vec2(1.0, 2.0, 3.0);', /^E3 vec2\(\) takes 2 numbers, and gets 3$/],
    ['float x = sqrt(-1.0);', /^E3 sqrt\(-1\) is no number/],
    ['float x = 1.0 / 0.0;', /^E3 divides by 0$/],
    ['uint h = 3u;', /^E3 there is no uint here \| use int; for a hash use random\(p\) or noise\(p\)$/],
    ['COLOR.r = fract(sin(UV.x) * 43758.5453);', /^W3 fract\(sin\(\.\.\.\)\) gives other numbers on another GPU \| random\(p\)/],
  ];
  for (const [body, want] of cases) { const got = inside(body); assert.equal(got.length, 1, `${body}: ${got.join(' / ')}`); assert.match(got[0], want); }
  // Faults do not hide one another, and nothing follows from one that is said.
  assert.deepEqual(inside('floot a = 1.0;\nfloat b = UV;\nCOLOR.r = b;\nCOLOR.g = nope;').map((l) => l.slice(0, 2)), ['E3', 'E4', 'E6']);
  assert.match(said('float f(float x) { return f(x); }\nvoid fragment() { COLOR.r = f(1.0); }')[0], /^E2 f\(\) calls itself/);
  assert.match(said('float f(float x) { if (x > 0.0) return 1.0; }\nvoid fragment() { COLOR.r = f(1.0); }')[0], /^E2 f\(\) does not return on every way/);
  assert.match(said('#define A 2.0\nvoid fragment() { }')[0], /^E2 '#define' is not read here: there is no preprocessor \| write: const float A = 2\.0;$/);
  assert.match(said('void mainImage(out vec4 c) { }')[0], /void fragment\(\)/);
  assert.match(said('void fragment() { }', '')[0], /^E1 the first line is to be shader_type/);
  assert.match(said('uniform int n;\nvoid fragment() { for (int i = 0; i < n; i++) { } }')[0], /hint_range\(1, 8\)/);
  // Any text at all is answered, and quickly.
  const whole = 'shader_type canvas_item;\nuniform vec4 c : source_color = vec4(1.0);\nvarying vec2 q;\nconst vec2 D[2] = { vec2(1.0), vec2(0.0) };\nvoid vertex() { q = VERTEX; }\nvoid fragment() { for (int i = 0; i < 3; i++) { COLOR.rgb += D[i].x * c.rgb; } if (q.x > 0.0) discard; else COLOR.a = 0.5; }\n';
  assert.deepEqual(compile(whole).faults, []);
  for (let i = 0; i < whole.length; i++) { compile(whole.slice(0, i)); compile(whole.slice(0, i) + whole.slice(i + 1)); compile(`${whole.slice(0, i)}(${whole.slice(i)}`); }
});

test('the guide: every effect in it compiles, and says nothing of itself that is not so', () => {
  const each = EFFECTS_GUIDE.split(/\n(?=\S)/).slice(1), sorts: string[] = [];
  let kind = '';
  for (const e of each) {
    const [head, ...body] = e.split('\n');
    if (/^[A-Z_]{3,}/.test(head)) kind = head.startsWith('CANVAS') ? 'canvas_item' : head.startsWith('SPATIAL') ? 'spatial' : 'sky';
    if (!body.join('').trim()) continue;
    const entry = kind === 'sky' ? 'sky' : /\(vertex/.test(head) ? 'vertex' : 'fragment';
    assert.deepEqual(compile(`shader_type ${kind};\nuniform float amount = 1.0;\nvoid ${entry}() {\n${body.join('\n')}\n}`).faults, [], head);
    sorts.push(kind);
  }
  assert.equal(sorts.length, 12);
  // What `guide shader` says each kind reads and writes is there.
  for (const [k, names] of [['canvas_item', 'UV COLOR TEXTURE SCREEN_TEXTURE SCREEN_UV TEXTURE_PIXEL_SIZE SCREEN_PIXEL_SIZE FRAGCOORD TIME SIZE PI TAU'], ['spatial', 'ALBEDO EMISSION ALPHA ROUGHNESS METALLIC NORMAL UV VIEW VERTEX CAMERA_POSITION_WORLD TIME SIZE'], ['sky', 'EYEDIR SKY_COORDS LIGHT0_DIRECTION COLOR TIME']]) for (const n of names.split(' ')) {
    assert.ok(SHADER_GUIDE.includes(n), n);
    assert.ok(!compile(`shader_type ${k};\nvoid ${k === 'sky' ? 'sky' : 'fragment'}() { ${/TEXTURE$/.test(n) ? `COLOR = texture(${n}, UV)` : /^(PI|TAU)$/.test(n) ? `COLOR.r = ${n}` : `vec4 x = vec4(0.0); if (${n} == ${n}) x.r = 1.0`}; }`).faults.length, `${k} ${n}`);
  }
});

test('what a pixel can cost is counted, and too much is refused', () => {
  const loops = (n: number): ReturnType<typeof compile> => compile(`shader_type canvas_item;\nvoid fragment() { for (int i = 0; i < ${n}; i++) for (int k = 0; k < 10; k++) COLOR.r += noise(UV); }`);
  assert.ok(loops(5).cost > 5 * 10 * 60 && loops(5).cost < 5 * 10 * 80 && !loops(5).faults.length);
  assert.match(loops(100).faults[0].msg, new RegExp(`fragment\\(\\) can take \\d+ steps a pixel, over ${MOST}`));
  // A loop may count to a uniform that has a most, and is held to it whatever it is given.
  const sh = compile('shader_type canvas_item;\nuniform int n : hint_range(1, 6) = 4;\nvoid fragment() { for (int i = 0; i < n; i++) COLOR.r += noise(UV); }');
  assert.ok(!sh.faults.length && sh.cost > 6 * 60);
  assert.deepEqual(values(sh, 'n:9999', 1).numbers.get('n'), [6, 0, 0, 0]);
});

test('check says what is wrong with a shader and with the line that names it', async () => {
  const file = game({ 'a.kiln': `world hz=60
entity a
  pos 0 0
  box 1 1
  shader a.gdshader
entity b
  pos 2 0
  box 1 1
  shader b.gdshader set=sped:2 amount=0.5
entity c
  pos 4 0
  box 1 1
  shader none.gdshader
entity d
  pos 6 0
  box 1 1
  shader s.gdshader
`, 'a.gdshader': 'shader_type canvas_item;\nvoid fragment() {\n  COLOR.r = x;\n  COLOR.g = y;\n}\n', 'b.gdshader': 'shader_type canvas_item;\nuniform float speed = 1.0;\nvoid vertex() { VERTEX.x += speed; }\n', 's.gdshader': 'shader_type spatial;\nvoid fragment() { }\n' });
  const r = await command('check', { file });
  assert.equal(r.code, 2);
  const has = (re: RegExp): void => assert.match(r.text, re);
  has(/^E K410 a\.gdshader:3 'x' is not known here/m);
  has(/^E K410 a\.gdshader:4 'y' is not known here/m);
  has(/^W K411 .*shader on 'b': set names 'sped', and b\.gdshader has no such uniform \(hint: it has: speed\)/m);
  has(/^W K411 .*shader on 'b' has amount=, and b\.gdshader has no uniform float amount/m);
  has(/^W K411 .*shader on 'b' moves corners, and what leaves its box is cut/m);
  has(/^W K312 .*shader on 'c' uses 'none\.gdshader', which is not next to the scene/m);
  has(/^W K411 .*shader on 'd': s\.gdshader is shader_type spatial, and what is drawn in 2D takes canvas_item/m);
  has(/^fail errors=2$/m);
  // In 3D a picture stands in place of its box, which is then not drawn.
  const deep = game({ 'a.kiln': 'world hz=60\nentity a\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -2 5\n  sprite image=tile.svg\n  shader s.gdshader\n', 'tile.svg': TILE, 's.gdshader': 'shader_type spatial;\nvoid fragment() { }\n' });
  assert.match((await command('check', { file: deep })).text, /^W K411 .*shader on 'a' does nothing: in 3D its picture is drawn in place of its box/m);
});

// Every function and turn of the language, each a square of a chart: the numbers they give are what the pixels show.
// `p` is a little off the square's own 0..1, so that no pixel's middle is just where a step is (floor(p * 8.0) with p * 8 a
// whole number): there the last bit of UV says which side it falls, and that bit is the GPU's own (macOS CI, 2026-12-23).
const CHART = `sin(p.x * 6.0) * 0.5 + 0.5; cos(p.x * 6.0) * 0.5 + 0.5; fract(tan(p.x)); asin(p.x) / 1.6; acos(p.x) / 1.6; atan(p.x * 3.0) / 1.6; atan(p.y - 0.5, p.x - 0.5) / TAU + 0.5; sinh(p.x) / 1.2; cosh(p.x) / 1.6; tanh(p.x)
exp(p.x) / 3.0; log(p.x + 1.0); exp2(p.x) / 2.0; log2(p.x + 1.0); sqrt(p.x); inversesqrt(p.x + 1.0); abs(p.x - 0.5) * 2.0; sign(p.x - 0.5) * 0.5 + 0.5; floor(p.x * 4.0) / 4.0; round(p.x * 4.0) / 4.0
ceil(p.x * 4.0) / 5.0; trunc(p.x * 8.0 - 4.0) / 8.0 + 0.5; fract(p.x * 3.0); mod(p.x * 5.0 - 2.5, 1.0); min(p.x, 0.5); max(p.x, p.y); clamp(p.x, 0.3, 0.7); mix(0.2, 0.9, p.x); step(0.5, p.x); smoothstep(0.2, 0.8, p.x)
smoothstep(0.8, 0.2, p.x); pow(p.x, 2.2); pow(p.x - 0.5, 2.0) * 4.0; radians(p.x * 57.0); degrees(p.x) / 58.0; length(p - 0.5); distance(p, vec2(0.0, 1.0)) / 1.5; dot(p, vec2(0.3, 0.6)); cross(vec3(p, 0.0), vec3(0.0, 1.0, 0.0)).z; normalize(p + 0.1).x
reflect(vec2(p.x, -1.0), vec2(0.0, 1.0)).x; refract(normalize(vec2(p.x, -1.0)), vec2(0.0, 1.0), 0.7).x; random(floor(p * 8.0)); noise(p * 6.0); noise(vec3(p * 6.0, 1.5)); random(floor(p.x * 8.0)); random(vec3(floor(p * 8.0), 2.0)); fwidth(p.x) * 8.0; dFdx(p.x) * 8.0; dFdy(p.y) * 8.0
(m2 * p).x * 0.7; (p * m2).x + 0.4; (m3 * vec3(p, 1.0)).y * 0.6; (transpose(m3) * vec3(p, 1.0)).z * 0.4; determinant(m2) * p.x; m3[1].x + p.x * 0.5; float(int(p.x * 5.0) % 3) / 3.0; float(int(p.x * 9.0) / 2) / 4.0; float(ivec2(p * 4.0).y) / 4.0; D[int(p.x * 4.0)].x
p.x > 0.5 ? 0.9 : 0.1; p.x > 0.3 && p.y < 0.7 ? 1.0 : 0.0; p.x < 0.3 || !(p.y < 0.7) ? 1.0 : 0.0; vec2(ivec2(p * 2.0)) == vec2(1.0) ? 1.0 : 0.2; loops(p); early(p.x); parts(p); vec4(p, 0.2, 1.0).bg.y; texture(tex, p * 2.0).r; texture(tex, p).g
own.x; float(count) / 9.0; tint.g; on ? p.x : p.y; UV.x; SCREEN_UV.y; FRAGCOORD.x * SCREEN_PIXEL_SIZE.x; fract(TIME * 3.0); noise(p * 40.0 + 1000.0); float(D.length()) / 5.0`.split(/[;\n]\s*/);
const SHADER = `shader_type canvas_item;
uniform vec2 own = vec2(0.25, 0.5);
uniform int count : hint_range(1, 9) = 3;
uniform vec3 tint : source_color = vec3(0.1, 0.2, 0.3);
uniform bool on = true;
uniform sampler2D tex : filter_nearest;
const float THIRD = 1.0 / 3.0;
const vec2 D[4] = { vec2(0.1, 0.0), vec2(0.4, 0.0), vec2(THIRD * 2.0, 0.0), vec2(0.9, 0.0) };
float loops(vec2 p) { float s = 0.0; for (int i = 0; i < count; i++) { if (i == 2) continue; for (float k = 0.0; k < 1.0; k += 0.25) { if (k > p.x) break; s += 0.02; } } for (int i = 4; i >= 0; i -= 2) s += 0.05; return s; }
float early(float x) { if (x < 0.3) { return 0.2; } else if (x < 0.6) return 0.5; x *= 0.9; return x; }
float parts(vec2 p) { vec4 v = vec4(0.0); v.xy = p; v.zw = v.yx * 0.5; v.wx += vec2(0.1); v.y *= 0.5; v.rgb -= 0.05; mat2 m = mat2(1.0); m[0].y = p.y; m[1] = v.zw; int n = 0; n++; n += 2; return (m * v.xy).y + float(n) * 0.1; }
void fragment() {
  vec2 g = UV * vec2(10.0, 8.0);
  vec2 p = fract(g) * 0.997 + 0.0013;
  int cell = int(floor(g.y)) * 10 + int(floor(g.x));
  mat2 m2 = mat2(vec2(cos(0.5), sin(0.5)), vec2(-sin(0.5), cos(0.5)));
  mat3 m3 = mat3(vec3(1.0, 0.2, 0.3), vec3(0.4, 1.0, 0.6), vec3(0.1, 0.2, 1.0));
  float v = 0.0;
${CHART.map((c, i) => `  if (cell == ${i}) { v = ${c}; }`).join('\n')}
  COLOR = vec4(v, v * 0.5 + p.y * 0.25, 1.0 - v, 1.0);
}
`;
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#204080"/><rect width="4" height="4" fill="#e0a020"/><rect x="4" y="4" width="4" height="4" fill="#60c0f0"/></svg>`;

test('one text, one picture: the whole language in 2D, on WebGPU and on WebGL2', { timeout: 120_000 }, async () => {
  assert.equal(CHART.length, 80);
  assert.deepEqual(compile(SHADER).faults, []);
  const line = '  shader chart.gdshader set=own:0.7,0.1;count:5;tint:#1f7a33;tex:tile.svg\n', files = { 'chart.gdshader': SHADER, 'tile.svg': TILE };
  const flat = game({ 'a.kiln': `world hz=60\nentity a\n  pos 0 0\n  box 1 1\nentity w\n${line}`, ...files }), deep = game({ 'a.kiln': `world hz=60\nentity a\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -2 5\nentity w\n${line}`, ...files });
  const [two, gl, gpu] = await Promise.all([shot(flat, '', 20, [640, 480]), shot(deep, 'webgl2', 20, [640, 480]), shot(deep, 'webgpu', 20, [640, 480])]);
  assert.deepEqual([two.renderer, gl.renderer, gpu.renderer], ['2d', 'webgl2', 'webgpu']);
  for (const s of [two, gl, gpu]) assert.deepEqual(s.errors, []);
  for (const [n, of] of [[two.pic.width, 10], [two.pic.height, 8]]) for (let i = 0; i < n; i++) { const v = ((((i + 0.5) * of) / n % 1) * 0.997 + 0.0013) * 8; assert.ok(Math.abs(v - Math.round(v)) > 1e-4, `pixel ${i} of ${n} is on a step`); }
  // Not one colour, and not the same in each square: the chart is there.
  const at = (p: Picture, x: number, y: number): string => p.rgba.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3).join();
  assert.ok(new Set(CHART.map((_, i) => at(two.pic, Math.round((i % 10 + 0.5) * two.pic.width / 10), Math.round((Math.floor(i / 10) + 0.5) * two.pic.height / 8)))).size > 50);
  for (const [name, a, b] of [['2D and WebGL2', two, gl], ['2D and WebGPU', two, gpu]] as const) {
    const cells = CHART.map((c, i): [string, number] => {
      let n = 0, of = 0;
      const w = a.pic.width, h = a.pic.height, col = i % 10, row = Math.floor(i / 10);
      for (let y = Math.ceil(row * h / 8); y < (row + 1) * h / 8; y++) for (let x = Math.ceil(col * w / 10); x < (col + 1) * w / 10; x++, of++) if ([0, 1, 2].some((k) => Math.abs(a.pic.rgba[(y * w + x) * 4 + k] - b.pic.rgba[(y * w + x) * 4 + k]) > 2)) n++;
      return [c, n / of];
    });
    // A step (floor, >) may fall on the next pixel: one column or row of a square is 1.7%.
    assert.deepEqual(cells.filter(([, n]) => n > 0.035), [], name);
    assert.ok(apart(a.pic, b.pic, 2) < 0.004, `${name}: ${apart(a.pic, b.pic, 2)}`);
  }
});

const THREE = (): Record<string, string> => ({
  'a.kiln': `world hz=60
entity ground
  pos -6 1 -6
  box 12 0.5 12
  sprite color=#557755
entity mid
  pos 0 0 0
  eye 0 -3 9
entity same
  pos -2.5 -1 -1
  box 2 2 2
  sprite color=#ff8800
  shader ident.gdshader
  label words
entity water
  pos 0 -0.2 -1
  box 4 1 4
  sprite color=#3388cc
  shader water.gdshader
entity rock
  pos -4 -1.1 2
  box 2 2 2
  sprite color=#cc3344
  shader melt.gdshader amount=0.5
entity ghost
  pos -1 -1.5 2.5
  box 2 2 1
  rot 30 axis=y
  shader ghost.gdshader
entity ball
  pos 2 -2 2
  box 1.5 1.5 1.5
  round
  sprite color=#dddd55
  shader metal.gdshader
entity sky
  sky color=#88aacc fog=80
  shader sky.gdshader
entity view
  shader view.gdshader
`,
  'ident.gdshader': 'shader_type spatial;\nvoid fragment() { }\n',
  'water.gdshader': 'shader_type spatial;\nvoid vertex() { if (NORMAL.y > 0.5) VERTEX.y += sin(VERTEX.x * 3.0 + TIME * 2.0) * 0.15 + sin(VERTEX.z * 2.0) * 0.1; }\nvoid fragment() { ROUGHNESS = 0.2; ALBEDO = mix(ALBEDO, vec3(0.1, 0.3, 0.5), noise(UV * 6.0)); }\n',
  'melt.gdshader': 'shader_type spatial;\nuniform float amount = 1.0;\nvoid fragment() { float n = noise(UV * 4.0); if (n > amount) discard; if (n > amount - 0.08) EMISSION = vec3(1.0, 0.6, 0.1); }\n',
  'ghost.gdshader': 'shader_type spatial;\nvarying float high;\nvoid vertex() { high = VERTEX.y; }\nvoid fragment() { ALBEDO = vec3(0.7, 0.9, 1.0 - high * 0.2); ALPHA = 0.2 + 0.8 * pow(1.0 - abs(dot(NORMAL, VIEW)), 2.0); }\n',
  'metal.gdshader': 'shader_type spatial;\nvoid fragment() { METALLIC = 1.0; ROUGHNESS = 0.3; }\n',
  'sky.gdshader': 'shader_type sky;\nvoid sky() { COLOR = mix(vec3(0.9, 0.8, 0.7), vec3(0.2, 0.4, 0.8), clamp(EYEDIR.y * 3.0 + 0.4, 0.0, 1.0)); COLOR += vec3(0.3) * smoothstep(0.5, 0.7, noise(SKY_COORDS * 20.0 + TIME)); }\n',
  'view.gdshader': 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb *= 1.0 - 0.6 * distance(UV, vec2(0.5)); if (UV.y < 0.1) COLOR.rgb = texture(SCREEN_TEXTURE, UV + vec2(0.0, 0.4)).gbr; }\n',
});

test('materials, bent corners, see-through things, sky and the whole view: WebGPU and WebGL2 draw them alike', { timeout: 120_000 }, async () => {
  const file = game(THREE()), [gpu, gl] = await Promise.all(['webgpu', 'webgl2'].map((r) => shot(file, r, 20, [480, 360])));
  assert.deepEqual([gpu.renderer, gl.renderer, gpu.errors, gl.errors], ['webgpu', 'webgl2', [], []]);
  assert.ok(apart(gpu.pic, gl.pic, 3) < 0.02, `${apart(gpu.pic, gl.pic, 3)} are more than 3 apart`);
  assert.ok(stray(gpu.pic, gl.pic, 8) < 0.002 && stray(gl.pic, gpu.pic, 8) < 0.002, `${stray(gpu.pic, gl.pic, 8)} and ${stray(gl.pic, gpu.pic, 8)} are nowhere near`);
  // Each shader shows: without its line the picture is another.
  const text = readFileSync(file, 'utf8');
  for (const f of ['water', 'melt', 'ghost', 'metal', 'sky', 'view']) assert.ok(apart((await shot(game({ ...THREE(), 'a.kiln': text.replace(new RegExp(`\\n  shader ${f}.*`), '') }), 'webgl2', 20, [480, 360])).pic, gl.pic, 8) > 0.005, f);
  // One that changes nothing changes nothing.
  for (const [r, was] of [['webgpu', gpu], ['webgl2', gl]] as const) assert.equal(apart((await shot(game({ ...THREE(), 'a.kiln': text.replace('\n  shader ident.gdshader', '') }), r, 20, [480, 360])).pic, was.pic, 1), 0);
});

const TWO = (line = 'shader ident.gdshader', text = 'shader_type canvas_item;\nvoid fragment() { }\n'): Record<string, string> => ({
  'a.kiln': `world hz=60
entity ground
  pos 0 0
  box 16 10
  sprite color=#224455
entity a
  pos 1.13 1.27
  box 2 3
  vel 1 0
  sprite glyph=A color=#ff8800
  ${line}
entity b
  pos 7.3 1.2
  box 2 2
  round
  sprite color=#88ff00
  ${line}
entity c
  pos 11 5
  box 2 2
  pin bottom-right
  sprite image=tile.svg
  ${line}
expect at 20 a.pos.x > 1.4
`, 'tile.svg': TILE, 'ident.gdshader': text });

test('2D: a shader that changes nothing leaves every pixel; TIME is the tick\'s; no text moves a hash', { timeout: 120_000 }, async () => {
  const none = await shot(game({ ...TWO(), 'a.kiln': TWO()['a.kiln'].replaceAll('  shader ident.gdshader\n', '') + 'entity off\n  pos 1 1\n  box 0.01 0.01\n  sprite color=transparent\n  shader ident.gdshader\n' }));
  const same = await shot(game(TWO()));
  assert.deepEqual([none.errors, same.errors], [[], []]);
  assert.equal(apart(none.pic, same.pic, 1), 0);
  const wave = 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = vec3(fract(TIME)); }\n', a = game(TWO(undefined, wave));
  const t20 = await shot(a), again = await shot(a), t50 = await shot(a, '', 50);
  assert.equal(apart(t20.pic, again.pic, 0), 0);
  assert.ok(apart(t20.pic, t50.pic, 8) > 0.02);
  // Whatever the file says, and when it is wrong, the game is the same, in the page and headless.
  const wrong = await shot(game(TWO(undefined, 'shader_type canvas_item;\nvoid fragment() { COLOR = nope; }\n')));
  const text = TWO()['a.kiln'];
  assert.deepEqual([same.hash, t20.hash, wrong.hash], Array(3).fill(hash(run(text, { ticks: 20 }).world)));
  // It is drawn as if it had no shader, and the page says why.
  assert.equal(apart(wrong.pic, none.pic, 1), 0);
  assert.match(wrong.errors.join('\n'), /shader ident\.gdshader: line 2: 'nope' is not known here/);
});

test('2D: what a shader is given (TEXTURE beyond the box, the screen under it, turned things, tweens of amount)', { timeout: 120_000 }, async () => {
  // The middle of the view is the world's 8, 6; it is as many pixels a unit as fit 16 x 12.
  const px = (p: Picture, x: number, y: number): number[] => { const u = Math.min(p.width / 16, p.height / 12), i = (Math.floor(p.height / 2 + (y - 6) * u) * p.width + Math.floor(p.width / 2 + (x - 8) * u)) * 4; return [...p.rgba.subarray(i, i + 3)]; };
  const near = (a: number[], b: number[], what: string): void => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 3), `${what}: ${a} for ${b}`);
  const scene = (name: string, box: string, more = ''): string => `world hz=60\nentity ground\n  pos 0 0\n  box 16 12\n  sprite color=#204060\nentity left\n  pos 0 0\n  box 4 12\n  sprite color=#ff0000\nentity a\n  ${box}\n  sprite color=#ffffff\n  shader ${name} ${more}\ncamera\n`.replace('camera\n', 'entity cam\n  pos 8 6\n  camera 16 12\n');
  const edge = await shot(game({ 'a.kiln': scene('e.gdshader', 'pos 8 4\n  box 2 2', 'grow=0.5'), 'e.gdshader': 'shader_type canvas_item;\nvoid fragment() { if (texture(TEXTURE, UV).a < 0.5) COLOR = vec4(0.0, 1.0, 0.0, 1.0); }\n' }));
  near(px(edge.pic, 9, 5), [255, 255, 255], 'the box'); near(px(edge.pic, 7.75, 5), [0, 255, 0], 'the room round it'); near(px(edge.pic, 7.25, 5), [32, 64, 96], 'beyond');
  const lens = await shot(game({ 'a.kiln': scene('s.gdshader', 'pos 8 4\n  box 2 2'), 's.gdshader': 'shader_type canvas_item;\nuniform sampler2D under : hint_screen_texture;\nvoid fragment() { COLOR = UV.x < 0.5 ? texture(under, SCREEN_UV) : texture(under, SCREEN_UV - 8.0 * dFdx(SCREEN_UV) / dFdx(VERTEX.x)); }\n' }));
  near(px(lens.pic, 8.4, 5), [32, 64, 96], 'what is under it'); near(px(lens.pic, 9.5, 5), [255, 0, 0], 'eight units to the left');
  const turned = await shot(game({ 'a.kiln': scene('t.gdshader', 'pos 8 4\n  box 4 2\n  rot 90'), 't.gdshader': 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = UV.x < 0.5 ? vec3(1.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0); }\n' }));
  near(px(turned.pic, 10, 3.7), [255, 255, 0], 'its left, turned up'); near(px(turned.pic, 10, 6.3), [0, 0, 255], 'its right, turned down');
  const eased = await shot(game({ 'a.kiln': scene('m.gdshader', 'pos 8 4\n  box 2 2\n  tween shader.amount 0 1 curve=linear', 'amount=1'), 'm.gdshader': 'shader_type canvas_item;\nuniform float amount;\nvoid fragment() { COLOR.rgb = vec3(amount); }\n' }), '', 30);
  near(px(eased.pic, 9, 5), [128, 128, 128], 'half way');
  for (const s of [edge, lens, turned, eased]) assert.deepEqual(s.errors, []);
});

test('a build carries shaders only for a game that has one, and draws them; a link holds them', { timeout: 120_000 }, async () => {
  const out = (): string => mkdtempSync(join(tmpdir(), 'kiln-shader-out-'));
  const bare = out(), plain = build(game({ ...TWO(), 'a.kiln': TWO()['a.kiln'].replaceAll('  shader ident.gdshader\n', '') }), bare);
  assert.ok(!plain.parts.includes('shaders') && !plain.written.some((f) => /shader/.test(f) && f.startsWith('engine/')));
  for (const f of readdirSync(join(bare, 'engine'), { recursive: true }) as string[]) if (f.endsWith('.js')) assert.ok(!/shader(files|2|3)\b|gdshader/.test(readFileSync(join(bare, 'engine', f), 'utf8')), f);
  for (const [files, renderers] of [[TWO(undefined, 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = COLOR.bgr; }\n'), ['']], [THREE(), ['webgpu', 'webgl2']]] as const) {
    const file = game(files), dir = out(), b = build(file, dir);
    assert.ok(b.parts.includes('shaders') && !b.written.includes('engine/src/shadertext.js'));
    assert.equal(b.written.includes('engine/web/shader3.js'), files !== undefined && renderers.length > 1);
    const site = await host(dir);
    try {
      for (const r of renderers) {
        const asked: string[] = [], page = await openSite(browser, site, `?paused&offscreen&panel${r ? `&renderer=${r}` : ''}`, { width: 320, height: 240 }, { init: "window.gls = []; { const was = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { const g = was.call(this, k, ...a); if (k === 'webgl2') window.gls.push(g); return g; }; }", network: (m, p) => { if (m === 'Network.requestWillBeSent') asked.push(p.request.url); } });
        const png = await page.eval<string>('(async () => { kiln.runTo(20); return (await kiln.shot()).png; })()');
        assert.deepEqual(page.errors(), []);
        assert.ok(apart(decodePng(Buffer.from(png.slice(png.indexOf(',') + 1), 'base64')), (await shot(file, r)).pic, 3) < 0.002, `the built page, ${r || '2d'}`);
        assert.deepEqual(asked.filter((u) => !u.startsWith(site.files.prefix) && !/^(data|blob):/.test(u)), []);
        // A GPU that gives up while it draws them takes the shaders, not the game.
        if (!r) {
          const left = await page.eval<{ tick: number; same: boolean }>("(async () => { for (const g of window.gls) g.getExtension('WEBGL_lose_context').loseContext(); await new Promise((r) => setTimeout(r, 200)); const h = kiln.runTo(40); return { tick: kiln.world.tick, same: h === kiln.hash() && (await kiln.shot()).png.length > 1000 }; })()");
          assert.deepEqual(left, { tick: 40, same: true });
          assert.match(page.errors().join('\n'), /the GPU was lost while it drew shaders/);
        }
        await page.close();
      }
    } finally { site.close(); }
  }
  const link = shareLink(game(TWO()));
  assert.ok(!link.why, link.why);
  // As written: the page of links reads it, as it does not trust it.
  assert.match(Buffer.from(link.packed.files.get('ident.gdshader')!).toString(), /^shader_type canvas_item;/);
  assert.ok(build(game(TWO()), out(), { edition: 'standard' }).written.includes('engine/src/shadertext.js'));
  // A wrong one is said by the build too, and leaves the built game running.
  assert.match(build(game(TWO(undefined, 'shader_type canvas_item;\nvoid fragment() { COLOR = nope; }\n')), out()).warnings.join('\n'), /^W K410 ident\.gdshader:2 'nope' is not known here/m);
});

test('a browser without WebGL2: a game with no shader never hears of it; one with a shader is drawn without, and says so', { timeout: 60_000 }, async () => {
  const none = await launch({ args: ['--disable-3d-apis'] });
  try {
    const bare = { ...TWO(), 'a.kiln': TWO()['a.kiln'].replaceAll('  shader ident.gdshader\n', '') };
    const [plain, wanted] = [await shot(game(bare), '', 20, [320, 240], none), await shot(game(TWO(undefined, 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = COLOR.bgr; }\n')), '', 20, [320, 240], none)];
    assert.deepEqual(plain.errors, []);
    assert.deepEqual(wanted.errors, ['shaders need WebGL2, which this browser has not: the game is drawn without them']);
    assert.equal(apart(plain.pic, wanted.pic, 1), 0);
  } finally { await none.close(); }
});

test('2D: a picture another site does not lend leaves its entity plain, and the game goes on', { timeout: 60_000 }, async () => {
  const other = await listen((url) => (url.endsWith('.svg') ? { path: 'a.svg', body: TILE } : undefined));
  try {
    const text = TWO(undefined, 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = COLOR.bgr; }\n')['a.kiln'].replace('tile.svg', `${other.url}tile.svg`);
    const p = await openPlayer(game({ ...TWO(), 'a.kiln': text }), { browser, closePage: true, width: 320, height: 240 });
    try {
      // The picture is drawn as it was; the shader stays on what is not another site's.
      const got = await p.page.eval<{ hash: string; drawn: boolean }>(`(async () => { kiln.runTo(10); await kiln.shot().catch(() => {}); return { hash: kiln.runTo(20), drawn: true }; })()`);
      assert.equal(got.hash, hash(run(text, { ticks: 20 }).world));
      assert.deepEqual(p.page.errors().filter((e) => /shader/.test(e)).map((e) => /not on '(\w+)', whose picture is on another site/.exec(e)?.[1]), ['c']);
    } finally { await p.close(); }
  } finally { other.close(); }
});

test('a shader saved while the game plays is drawn without a restart; one saved wrong leaves the one before', { timeout: 60_000 }, async () => {
  const file = game(TWO(undefined, 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = vec3(1.0, 0.0, 0.0); }\n')), path = file.replace('a.kiln', 'ident.gdshader');
  const p = await openPlayer(file, { browser, closePage: true, width: 320, height: 240, watch: true });
  try {
    const red = (): Promise<string> => p.page.eval<string>(`(async () => { const s = await kiln.shot(), im = new Image(); im.src = s.png; await im.decode(); const c = document.createElement('canvas'); c.width = 320; c.height = 240; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, 320, 240).data, n = {}; for (let i = 0; i < d.length; i += 4) { const k = d[i] + ' ' + d[i + 1] + ' ' + d[i + 2]; n[k] = (n[k] ?? 0) + 1; } return ['255 0 0', '0 255 0'].filter((k) => n[k] > 500).join(); })()`);
    const until = (n: number): Promise<unknown> => p.page.eval(`(async () => { for (let i = 0; i < 400 && kiln.reloads().length < ${n}; i++) await new Promise((r) => setTimeout(r, 25)); return kiln.reloads().length; })()`);
    await p.page.eval('(async () => { for (let i = 0; i < 400 && !kiln.watching(); i++) await new Promise((r) => setTimeout(r, 25)); kiln.runTo(20); })()');
    assert.equal(await red(), '255 0 0');
    writeFileSync(path, 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = vec3(0.0, 1.0, 0.0); }\n');
    await until(1);
    assert.equal(await red(), '0 255 0');
    writeFileSync(path, 'shader_type canvas_item;\nvoid fragment() { COLOR.rgb = vec3(0.0, 1.0); }\n');
    await until(2);
    const last = await p.page.eval<{ error?: string; tick: number }>('kiln.reloads().at(-1)');
    assert.match(last.error ?? '', /ident\.gdshader: line 2: vec3\(\) takes 3 numbers, and gets 2/);
    assert.deepEqual([last.tick, await red()], [20, '0 255 0']);
  } finally { await p.close(); }
});
