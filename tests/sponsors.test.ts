// The support details and sponsor list are generated from website/sponsors.json into the website
// and the two READMEs (scripts/sponsors.ts). Here: the committed files match the data, the data
// format refuses what must not be published (an amount, an unknown key), and names are escaped.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { holes, scene, SHAPES, svg, type ShapeName } from '../scripts/kilnfire.ts';
import { applyRegions, escMd, loadData, marker, ordered, renderRegion, scenes, stale, TARGETS, validate, type Data } from '../scripts/sponsors.ts';
import { parseScene } from '../src/scene.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const empty = (): Data => ({ account: { bank: '', holder: '', number: '' }, uses: { en: '', ko: '' }, sponsors: [] });
const withSponsors = (sponsors: unknown[]) => ({ ...empty(), sponsors });

test('sponsors: the website and READMEs match website/sponsors.json', () => {
  loadData();
  assert.deepEqual(stale(), [], 'run: node scripts/sponsors.ts');
  for (const t of TARGETS) {
    const text = readFileSync(root + t.file, 'utf8');
    for (const r of ['support', 'sponsors'] as const) assert.equal(text.split(marker(r, 'start')).length, 2, `${t.file}: one ${r} region`);
  }
});

test('sponsors: a valid file has no problems', () => {
  assert.deepEqual(validate(empty()), []);
  assert.deepEqual(validate({ account: { bank: 'Some Bank', holder: 'Kiln', number: '123-456 789' }, uses: { en: 'Test machines.', ko: '시험용 기계.' }, sponsors: [] }), []);
  assert.deepEqual(validate(withSponsors([{ name: '김하늘', date: '2026-12-01' }, { name: 'A', date: '2026-12-02', note: 'thanks' }])), []);
});

test('sponsors: an amount or an unknown key is refused', () => {
  const amount = validate(withSponsors([{ name: 'A', date: '2026-12-01', amount: 10000 }]));
  assert.equal(amount.length, 1);
  assert.match(amount[0], /unknown key "amount".*not published/);
  assert.match(validate(withSponsors([{ name: 'A', date: '2026-12-01', email: 'a@b.c' }])).join(), /unknown key "email"/);
  assert.match(validate({ ...empty(), total: 1 }).join(), /unknown key "total"/);
  assert.match(validate({ ...empty(), account: { bank: '', holder: '', number: '', iban: '' } }).join(), /unknown key "iban"/);
  assert.match(validate({ account: empty().account, uses: empty().uses }).join(), /missing key "sponsors"/);
  assert.match(validate(withSponsors([{ date: '2026-12-01' }])).join(), /missing key "name"/);
});

test('sponsors: bad dates, names and numbers are refused', () => {
  for (const date of ['2026-02-30', '2026-13-01', '2026-1-01', '01-12-2026', '', 20261201]) {
    assert.match(validate(withSponsors([{ name: 'A', date }])).join(), /date: a real date/, String(date));
  }
  for (const name of ['', ' A', 'A\nB', 'x'.repeat(81), 3]) assert.match(validate(withSponsors([{ name, date: '2026-12-01' }])).join(), /name:/, JSON.stringify(name));
  assert.match(validate(withSponsors([{ name: 'A', date: '2026-12-01', note: '' }])).join(), /note:/);
  for (const number of ['12a34', '-123', '123-', 'IBAN 1']) {
    assert.match(validate({ ...empty(), account: { bank: '', holder: '', number } }).join(), /account\.number/, number);
  }
  assert.match(validate([]).join(), /must be an object/);
  assert.match(validate({ ...empty(), sponsors: {} }).join(), /must be a list/);
});

test('sponsors: names and notes are escaped in HTML and Markdown', () => {
  const data: Data = { ...empty(), sponsors: [{ name: '<script>alert(1)</script> & "김"', date: '2026-12-01', note: "it's <b>bold</b> *x* [l](u)" }] };
  const html = renderRegion(data, 'sponsors', 'html', 'en');
  assert.ok(!html.includes('<script>') && !html.includes('<b>'), html);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;김&quot;/);
  assert.match(html, /it&#39;s &lt;b&gt;bold&lt;\/b&gt;/);
  const md = renderRegion(data, 'sponsors', 'md', 'ko');
  assert.ok(!md.includes('<script>') && !md.includes('<b>'), md);
  assert.match(md, /\\\*x\\\* \\\[l\\\]\\\(u\\\)/);
  assert.equal(escMd('1. first'), '1\\. first');
  assert.equal(escMd('- dash'), '\\- dash');
  const account: Data = { ...empty(), account: { bank: '<i>Bank</i>', holder: 'A & B', number: '1-2' } };
  assert.match(renderRegion(account, 'support', 'html', 'en'), /<dd>&lt;i&gt;Bank&lt;\/i&gt;<\/dd><\/div>\n<div><dt>Account holder<\/dt><dd>A &amp; B<\/dd>/);
});

test('sponsors: empty fields show a placeholder, filled ones do not', () => {
  const html = renderRegion(empty(), 'support', 'html', 'ko');
  assert.equal(html.match(/class="empty">아직 비어 있음/g)?.length, 4);
  assert.match(html, /class="wait"/);
  assert.match(renderRegion(empty(), 'sponsors', 'html', 'en'), /No sponsors yet\./);
  assert.match(renderRegion(empty(), 'sponsors', 'md', 'ko'), /아직 후원자가 없습니다\./);
  const full: Data = { account: { bank: 'B', holder: 'H', number: '1' }, uses: { en: 'U', ko: 'U' }, sponsors: [] };
  for (const kind of ['html', 'md'] as const) {
    const out = renderRegion(full, 'support', kind, 'en');
    assert.ok(!/Not filled in yet|do not send/.test(out), out);
  }
});

test('sponsors: oldest first, then by name, whatever the file order', () => {
  const list = [
    { name: 'b', date: '2026-12-02' },
    { name: '나', date: '2026-12-01' },
    { name: 'a', date: '2026-12-02' },
    { name: 'Z', date: '2026-12-01' },
  ];
  assert.deepEqual(ordered(list).map((s) => s.name), ['Z', '나', 'a', 'b']);
  const page = '<!-- kiln:support:start -->STALE<!-- kiln:support:end --> x <!-- kiln:sponsors:start --><!-- kiln:sponsors:end -->';
  const once = applyRegions(page, { ...empty(), sponsors: list }, 'html', 'en');
  assert.equal(applyRegions(once, { ...empty(), sponsors: [...list].reverse() }, 'html', 'en'), once, 'the same bytes from either order');
  assert.ok(!once.includes('STALE') && once.includes(' x '));
  assert.throws(() => applyRegions('<!-- kiln:support:start -->', empty(), 'md', 'en'), /exactly one/);
  assert.throws(() => applyRegions(page + page, empty(), 'md', 'en'), /exactly one/);
});

// The sponsor page (website/ko/support/): the kiln's lit holes, the still picture and the fire's scene say the same number.
const people = (k: number): Data => ({ ...empty(), sponsors: Array.from({ length: k }, (_, i) => ({ name: `s${i}`, date: '2026-12-01' })) });

test('sponsor page: one hole lit a sponsor, in the picture and in the scene, and never more than 100', () => {
  for (const name of Object.keys(SHAPES) as ShapeName[]) {
    assert.equal(holes(SHAPES[name]).length, 100);
    for (const k of [0, 1, 37, 100]) {
      const count = (cls: string): number => new RegExp(`class="${cls}" d="([^"]*)"`).exec(svg(name, k))?.[1].split('M').length ?? 1;
      assert.equal(count('lit') - 1, k, `${name} ${k} lit`);
      assert.equal(count('dark') - 1, 100 - k, `${name} ${k} dark`);
      const w = parseScene(scene(name, k), name).world;
      assert.equal(w.names.filter((n) => /^hole\d+$/.test(n ?? '')).length, k);
    }
  }
  assert.match(renderRegion(people(120), 'count', 'page', 'ko'), /<b>120명<\/b>/);
  assert.deepEqual(scenes(people(120)), scenes(people(100)));
});

test('sponsor page: the copy button is disabled until the whole account is there', () => {
  const none = renderRegion(empty(), 'support', 'page', 'ko');
  assert.equal(none.match(/<dd class="empty">준비 중<\/dd>/g)?.length, 3);
  assert.match(none, /<button type="button" id="copy" disabled>/);
  assert.match(none, /보내지 말아 주세요/);
  const half = renderRegion({ ...empty(), account: { bank: 'B', holder: '', number: '1-2' } }, 'support', 'page', 'ko');
  assert.match(half, /id="copy" disabled/);
  const full = renderRegion({ ...empty(), uses: { en: 'U', ko: 'U' }, account: { bank: '<B>', holder: 'H', number: '1-2' } }, 'support', 'page', 'ko');
  assert.match(full, /<button type="button" id="copy">계좌번호 복사/);
  assert.match(full, /<dd id="number">1-2<\/dd>/);
  assert.ok(!/준비|보내지 말아|<B>/.test(full), full);
});

test('sponsor page: nothing from outside, and the heading font has every letter of the headings', () => {
  const dir = root + 'website/ko/support/', html = readFileSync(dir + 'index.html', 'utf8');
  for (const f of ['index.html', 'support.css', 'support.js']) {
    const text = readFileSync(dir + f, 'utf8');
    assert.ok(!/(?:src|srcset|action)="?(?:https?:)?\/\/|url\(["']?(?:https?:)?\/\/|<link[^>]+href="(?:https?:)?\/\/|(?:fetch|import)\(['"`]https?:/.test(text), `${f} loads something from outside`);
  }
  const have = new Set(readFileSync(dir + 'hahmlet-kiln.txt', 'utf8') + ' ');
  const said = [...html.matchAll(/<h[12][^>]*>(.*?)<\/h[12]>|<a class="brand"[^>]*>(.*?)<\/a>/gs)].map((m) => (m[1] ?? m[2]).replace(/<[^>]+>/g, '')).join('');
  assert.deepEqual([...new Set(said)].filter((c) => !have.has(c)), [], 'run scripts/kilnfont.py');
});

test('sponsor page: the engine a build gives has what support.js asks it for', () => {
  const out = mkdtempSync(join(tmpdir(), 'kiln-fire-'));
  try {
    execFileSync(process.execPath, [root + 'src/cli.ts', 'build', root + 'website/ko/support/fire/kiln-wide.kiln', '--out', out], { stdio: 'pipe' });
    const has = (f: string, name: string): void => assert.match(readFileSync(join(out, 'engine', f), 'utf8'), new RegExp(`export function ${name}\\b`), f);
    has('src/scene.js', 'parseScene');
    has('src/sim.js', 'step');
    has('web/particles.js', 'makeParticles');
    for (const f of ['kiln-wide.kiln', 'kiln-tall.kiln', 'flame.png', 'glow.png', 'smoke.png']) assert.ok(existsSync(join(out, 'game', f)), f);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
