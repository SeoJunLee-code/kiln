// The pictures, sounds and OBJ models a scene names, as `check` reads them: a broken one (K382) and
// one too big (K381) are said, and every asset of the examples and the templates passes.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assetFaults, svgFault } from '../src/assetcheck.ts';
import { command } from '../src/commands.ts';

const ex = (name: string): Buffer => readFileSync(new URL(`../examples/${name}`, import.meta.url));
const third = (b: Uint8Array): Uint8Array => b.slice(0, Math.floor(b.length / 3));
/** What check says (K38x lines alone) of a scene with these lines on its entity, beside this file. */
const said = async (line: string, file: string, bytes: Uint8Array | string): Promise<string[]> => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-assets-'));
  writeFileSync(join(dir, file), bytes);
  writeFileSync(join(dir, 's.kiln'), `world hz=60\nentity a\n  pos 0 0\n  box 1 1\n  ${line}\nentity b\n  pos 3 0\n  box 1 1\n  ${line}\n`);
  return (await command('check', { file: join(dir, 's.kiln') })).text.split('\n').filter((l) => / K38\d /.test(l));
};

test('assetcheck: a file cut short is said once, with who uses it, and the whole one is not', async () => {
  const cases: [string, string, RegExp][] = [
    ['sprite image=robot.svg', 'robot.svg', /^W K382 \S+ sprite on 'a' uses image 'robot\.svg', which is broken: it ends .*line \d+.* \(hint: /],
    ['sprite image=totem.png', 'totem.png', /^W K382 \S+ sprite on 'a' uses image 'totem\.png', which is broken: it ends at byte 1062, before its last chunk/],
    ['sky env=studio.env.png', 'studio.env.png', /^W K382 \S+ sky on 'a' uses env 'studio\.env\.png', which is broken/],
    ['particles rate=2 image=bat.svg', 'bat.svg', /^W K382 \S+ particles on 'a' use image 'bat\.svg', which is broken/],
    ['tiles paint=g:grass.svg\n    gg', 'grass.svg', /^W K382 \S+ tiles on 'a' paints 'g' with image 'grass\.svg', which is broken/],
    ['sound load:door.wav', 'door.wav', /^W K382 \S+ sound on 'a' uses 'door\.wav', which is broken: it has \d+ of the \d+ bytes of sound/],
    ['sprite mesh=spire.obj', 'spire.obj', /^W K382 \S+ sprite on 'a' uses mesh 'spire\.obj', which is broken: /],
  ];
  for (const [line, file, want] of cases) {
    assert.deepEqual(await said(line, file, ex(file)), [], `${file} is whole`);
    const cut = await said(line, file, third(ex(file)));
    assert.equal(cut.length, 1, `${file}: ${cut.join('\n')}`);
    assert.match(cut[0], want);
  }
  assert.match((await said('sprite image=a.png', 'a.png', ''))[0], /which is broken: it is empty/);
});

test('assetcheck: a face the player would leave out is said with its line', async () => {
  const gem = ex('gem.obj').toString();
  assert.match((await said('sprite mesh=g.obj', 'g.obj', gem.replace(/^f \d+/m, 'f 9999')))[0], /which is broken: line \d+: a face \(f\) names vertex 9999, and 6 are above it, so it is not drawn whole/);
  assert.match((await said('sprite mesh=g.obj', 'g.obj', gem.replace(/^v 0 1 0/m, 'v 0 1')))[0], /line \d+: a vertex \(v\) needs three numbers/);
  assert.match((await said('sprite mesh=g.obj', 'g.obj', 'v 0 0 0\nv 1 0 0\nv 0 1 0\n'))[0], /it has no faces/);
  // Corners with uv and normal, and counted from the end, are read as the player reads them.
  assert.deepEqual(await said('sprite mesh=g.obj', 'g.obj', 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1/1/1 2//2 -1\n'), []);
});

test('assetcheck: a file or a picture over the budget is said (K381), one under it is not', async () => {
  const note = `<!--${'x'.repeat(9 * 1024 * 1024)}-->`, svg = ex('hero.svg').toString().replace(/<\/svg>\s*$/, '');
  assert.match((await said('sprite image=h.svg', 'h.svg', `${svg}${note}</svg>`))[0], /^W K381 \S+ sprite on 'a' uses image 'h\.svg', a file of 9\.00\d+ MB, over the budget of 8 MB for one file \(hint: /);
  const wav = ex('coin.wav'), long = new Uint8Array(9 * 1024 * 1024);
  long.set(wav); new DataView(long.buffer).setUint32(40, long.length - 44, true);
  assert.match((await said('sound load:c.wav', 'c.wav', long))[0], /^W K381 \S+ sound on 'a' uses 'c\.wav', a file of 9 MB, .*\.ogg or \.mp3/);
  // A picture small as a file and not once drawn: only the size in its header is changed here.
  const size = (w: number, h: number): Uint8Array => { const b = new Uint8Array(ex('totem.png')); const dv = new DataView(b.buffer); dv.setUint32(16, w); dv.setUint32(20, h); return b; };
  assert.deepEqual(assetFaults('p.png', size(8192, 4096)).map((f) => `${f.code} ${f.msg}`), ['K381 8192x4096 pixels, 128 MB in memory once drawn, over the budget of 4096x4096 for one picture']);
  assert.deepEqual(assetFaults('p.png', size(4096, 4096)), []);
});

test('assetcheck: what a browser draws or plays is not called broken', () => {
  for (const ok of [
    '<svg/>', '\ufeff<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "a>b" "c" [ <!ENTITY n "<x>"> ]>\n<!-- <g> --><svg a=">" b=\'"\'><style><![CDATA[ a<b ]]></style><g><path d="M0 0"/></g ></svg>\n<!-- end -->',
    '<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><svg:g/></svg:svg>',
  ]) assert.equal(svgFault(ok), undefined, ok);
  for (const [text, want] of [['', /no <svg>/], ['<html></html>', /<html>, not <svg>/], ['<svg>\n<g></svg>', /line 2: <\/svg> closes <g> of line 2/], ['<svg></g></svg>', /closes <svg>/], ['<svg a="1>', /ends inside what line 1 opens/], ['<svg>\n<g/>', /ends before <svg> of line 1 is closed/]] as [string, RegExp][]) assert.match(svgFault(text) ?? 'no fault', want, text);
  // A WAV from a writer that could not go back leaves its size at the most; a name does not say what a file is.
  const wav = new Uint8Array(ex('coin.wav')); new DataView(wav.buffer).setUint32(40, 0xffffffff, true);
  assert.deepEqual(assetFaults('c.wav', wav), []);
  assert.deepEqual(assetFaults('photo.png', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0])), []);
  assert.deepEqual(assetFaults('notes.txt', new Uint8Array(0)), []);
});

test('assetcheck: every picture, sound and OBJ of the examples and the templates passes', () => {
  let n = 0;
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(join(dir, e.name)); continue; }
      if (!/\.(svg|png|wav|obj)$/.test(e.name)) continue;
      n++;
      assert.deepEqual(assetFaults(e.name, new Uint8Array(readFileSync(join(dir, e.name)))), [], join(dir, e.name));
    }
  };
  for (const d of ['examples', 'templates']) walk(fileURLToPath(new URL(`../${d}/`, import.meta.url)));
  assert.ok(n > 30, `${n} files`);
});

test('check part.obj: its shape by the codes a GLB has, and a face that is lost as an error with its line', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-obj-')), gem = ex('gem.obj').toString(), faces = gem.match(/^f .*$/gm)!;
  const check = async (text: string): Promise<{ text: string; code: number }> => { writeFileSync(join(dir, 'g.obj'), text); return command('check', { file: join(dir, 'g.obj') }); };
  const whole = await check(gem);
  assert.equal(whole.code, 0);
  assert.match(whole.text, /^mesh triangles=8 vertices=6 shells=1 watertight=yes [\s\S]*^budget triangles=8\/100000 bytes=576\/[\s\S]*^collider hull [\s\S]*^ok validator=none warnings=0$/m);
  assert.match((await check(gem.replace(`${faces[4]}\n`, ''))).text, /^W K371 g\.obj 3 edges/m);
  assert.match((await check(gem.replace(faces[5], `f ${faces[5].split(' ').slice(1).reverse().join(' ')}`))).text, /^W K374 g\.obj 3 edges/m);
  const lost = await check(gem.replace(faces[0], 'f 1 2 9999')), line = gem.split('\n').indexOf(faces[0]) + 1;
  assert.equal(lost.code, 2);
  assert.match(lost.text, new RegExp(`^E K382 g\\.obj:${line} a face \\(f\\) names vertex 9999`, 'm'));
  assert.match(lost.text, /^fail errors=1 /m);
});
