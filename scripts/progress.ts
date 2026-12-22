// Builds the public progress page (one static HTML file, no script) from files in this repository:
// the scoreboard counts in docs/PARITY.md, the steps in ROADMAP.md, the gallery entries, the
// outside-contributor numbers from `scripts/community.ts`, and the Time-to-Verified-Game series
// (proof/ttvg/*/*/series.json). Its first section gathers the key numbers (KPI) in one place.
// Nothing on the page is typed by hand.
//   node scripts/progress.ts [--community community.json] [--out site/progress/index.html]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEntries } from './gallery.ts';
import { LADDER_STEPS, type Community } from './community.ts';
import { cells, median, ratios, readSeries, type Cell } from './ttvg.ts';

const root = fileURLToPath(new URL('../', import.meta.url));

export interface Counts {
  date: string;
  rows: number;
  full: number;
  part: number;
  works: number;
  none: number;
  editions: { edition: string; full: number; part: number; works: number; none: number; number: number; rows: number }[];
}

export function parityCounts(md: string): Counts {
  const m = /Counted on (\d{4}-\d{2}-\d{2}), (\d+) rows:\s+\*\*(\d+) gated in full,\s+(\d+) gated in part,\s+(\d+) works,\s+(\d+) none\*\*/.exec(md);
  if (!m) throw new Error('docs/PARITY.md: the "Counted on ..." sentence is not in the form progress.ts reads');
  const editions = [...md.matchAll(/^\| (all|Lite|Lite\?|Standard|—) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|$/gm)].map((r) => ({
    edition: r[1],
    full: +r[2],
    part: +r[3],
    works: +r[4],
    none: +r[5],
    number: +r[6],
    rows: +r[7],
  }));
  return { date: m[1], rows: +m[2], full: +m[3], part: +m[4], works: +m[5], none: +m[6], editions };
}

export interface Step {
  title: string;
  detail: string;
  state: string;
  done: boolean;
}
export interface Phase {
  key: 'Now' | 'Next' | 'Later';
  heading: string;
  steps: Step[];
}

/**
 * The Time-to-Verified-Game run the page shows (docs/CHARTER-2026-12-09.ko.md, the 100x measure):
 * the latest run with every spec on both engines, three series each. A newer full run replaces it here.
 */
export const TTVG_RUN = { dir: 'proof/ttvg/v12', date: '2026-12-10', result: 'proof/ttvg/RESULT-2026-12-10-v12.ko.md' };

export interface Ttvg { run: typeof TTVG_RUN; cells: Cell[]; ratios: ReturnType<typeof ratios> }

export function ttvgKpi(dir = root + TTVG_RUN.dir): Ttvg {
  const cs = cells(readSeries(dir));
  if (!cs.length) throw new Error(`${TTVG_RUN.dir}: no series.json, so the page has no Time-to-Verified-Game numbers`);
  if (new Set(cs.map((c) => `${c.protocol} ${c.models}`)).size > 1) throw new Error(`${TTVG_RUN.dir}: series judged by more than one protocol or pair of models, which one table does not hold`);
  return { run: TTVG_RUN, cells: cs, ratios: ratios(cs) };
}

const clock = (s: number): string => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : 'not passed');

const clean = (s: string) =>
  s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*`]/g, '')
    .trim();

export function roadmapPhases(md: string): Phase[] {
  const phases: Phase[] = [];
  let cur: Phase | null = null;
  for (const line of md.split('\n')) {
    const h = /^## (.+)$/.exec(line);
    if (h) {
      const key = (['Now', 'Next', 'Later'] as const).find((k) => h[1] === k || h[1].startsWith(`${k}:`));
      cur = key ? { key, heading: h[1], steps: [] } : null;
      if (cur) phases.push(cur);
      continue;
    }
    if (!cur || !line.startsWith('|') || /^\|[-| ]+\|$/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((c) => clean(c));
    if (cells[0] === 'Step') continue;
    const state = cells[2] ?? '';
    cur.steps.push({ title: cells[0], detail: cells[1] ?? '', state, done: /^done\b/i.test(state) });
  }
  return phases;
}

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function hoursText(h: number | null): string {
  if (h === null) return 'none yet';
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

export function render(input: { counts: Counts; phases: Phase[]; community: Community | null; games: ReturnType<typeof loadEntries>['entries']; generated: string; ttvg?: Ttvg }): string {
  const { counts: c, phases, community: k, games, ttvg: t } = input;
  const repo = k?.repo ?? 'SeoJunLee-code/kiln';
  const gh = `https://github.com/${repo}`;
  const pct = (n: number) => `${((n / c.rows) * 100).toFixed(1)}%`;
  const card = (n: string | number, label: string) => `<div class="card"><b>${esc(n)}</b><span>${esc(label)}</span></div>`;
  const outside = k && !k.error
    ? [card(k.people, 'people from outside'), card(k.prsMerged, 'outside pull requests merged'), card(k.prs, 'outside pull requests'), card(k.issues, 'outside issues'), card(k.gamesPublished, 'games published'), card(hoursText(k.firstAnswerHours), 'median time to a person’s first answer')].join('')
    : '<p class="muted">The numbers could not be read when this page was built. They will come back at the next build.</p>';
  const lad = k && !k.error && k.ladder
    ? `<h3>The ladder <small>people from outside, each counted once at every step they reached</small></h3><ol class="ladder">${LADDER_STEPS.map((st, i) => {
        const n = k.ladder[st.key];
        const prev = i ? k.ladder[LADDER_STEPS[i - 1].key] : 0;
        const share = i && prev ? ` <small>${Math.round((n / prev) * 100)}% of the step before</small>` : '';
        return `<li><b>${n}</b> ${esc(st.label)}${share}</li>`;
      }).join('')}</ol><p class="muted">Clones are not counted: the token this page is built with cannot read them, so the first step is a lower bound.</p>`
    : '';
  const bar = [
    ['full', c.full, 'gated in full'],
    ['part', c.part, 'gated in part'],
    ['works', c.works, 'works, no check'],
    ['none', c.none, 'not there'],
  ] as const;
  const other = c.rows - c.full - c.part - c.works - c.none;
  const ph = phases
    .map((p) => {
      const done = p.steps.filter((s) => s.done).length;
      const items = p.steps
        .map((s) => `<li class="${s.done ? 'done' : ''}"><span class="tick">${s.done ? '✓' : '○'}</span><div><b>${esc(s.title)}</b><p>${esc(s.detail)}</p>${s.state ? `<p class="state">${esc(s.state)}</p>` : ''}</div></li>`)
        .join('');
      return `<h3>${esc(p.heading)} <small>${done} of ${p.steps.length} done</small></h3><ul class="steps">${items}</ul>`;
    })
    .join('');
  const gallery = games.length
    ? `<ul class="games">${games
        .map(
          (g) =>
            `<li><b>${esc(g.title)}</b> <small>${esc(g.edition)}</small><p>${esc(g.description)}</p><p><a href="${esc(g.url)}" rel="nofollow noopener ugc">play</a> · <a href="${esc(g.repo)}" rel="nofollow noopener ugc">source</a> · by <a href="https://github.com/${esc(g.github)}" rel="nofollow noopener ugc">${esc(g.github)}</a></p></li>`,
        )
        .join('')}</ul>`
    : `<p class="muted">No game yet. Yours could be the first: it takes one small file, see <a href="${gh}/blob/main/gallery/README.md">gallery/README.md</a>.</p>`;
  // The key numbers, each from the section below that holds it in full.
  const stepsAll = phases.flatMap((p) => p.steps), stepsDone = stepsAll.filter((st) => st.done).length;
  const ratioText = (r: Ttvg['ratios'][number]) => (r.ratio === null ? 'no verdict' : `${r.ratio.toFixed(2)}×`);
  const kpi = [
    ...(t ? t.ratios.map((r) => card(ratioText(r), `Time-to-Verified-Game ${r.spec}: Godot's median time over Kiln's`)) : []),
    card(`${c.full + c.part} of ${c.rows}`, 'features a CI check guards'),
    card(`${stepsDone} of ${stepsAll.length}`, 'roadmap steps done'),
    ...(k && !k.error ? [card(k.people, 'people from outside'), card(k.gamesPublished, 'games published')] : []),
  ].join('');
  const ttvgRows = t
    ? t.cells.map((x) => `<tr><td>${esc(x.spec)}</td><td>${x.engine === 'kiln' ? 'Kiln' : 'Godot'}</td><td>${x.passed} of ${x.n}</td><td>${esc(clock(median(x.ttvg)))}</td><td>$${median(x.usd).toFixed(2)}</td><td>${x.interventions}</td><td>${Math.round(median(x.completeness) * 100)}%</td></tr>`).join('')
    : '';
  const ttvgTable = t
    ? `<h3>Time-to-Verified-Game <small>run of ${esc(t.run.date)}, three series per spec and engine</small></h3>
<p class="muted">From a fixed spec to a game an independent judge passes, by the same model with each engine (<a href="${gh}/blob/main/docs/CHARTER-2026-12-09.ko.md">the charter's measure</a>). A series that never passed counts as the slowest.</p>
<div class="wide"><table><thead><tr><th>Spec</th><th>Engine</th><th>Passed</th><th>Median time</th><th>Median cost</th><th>People stepping in</th><th>Checks passed</th></tr></thead><tbody>${ttvgRows}</tbody></table></div>
<p class="muted"><a href="${gh}/blob/main/${esc(t.run.result)}">The run's write-up</a> · <a href="${gh}/tree/main/${esc(t.run.dir)}">its series</a> · <code>node scripts/ttvg.ts table ${esc(t.run.dir)}</code></p>`
    : '';
  const edRows = c.editions
    .map((e) => `<tr><td>${esc(e.edition)}</td><td>${e.full}</td><td>${e.part}</td><td>${e.works}</td><td>${e.none}</td><td>${e.rows}</td></tr>`)
    .join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kiln: progress</title>
<meta name="description" content="Where Kiln stands: the scoreboard against Godot and Unity, the roadmap, and what people from outside have done with it.">
<style>
:root{color-scheme:light dark;--bg:#fbfaf7;--fg:#1c1b19;--mute:#6b675f;--line:#e2ded5;--card:#fff;--full:#2f7d4f;--part:#d29b2a;--works:#6a8fb8;--none:#b9b4a8;--ink:#c2410c}
@media(prefers-color-scheme:dark){:root{--bg:#161512;--fg:#ece9e2;--mute:#9a958a;--line:#34312b;--card:#1f1e1a;--full:#4cae78;--part:#e0b04a;--works:#7fa6cf;--none:#6b675f;--ink:#fb923c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:860px;margin:0 auto;padding:40px 20px 80px}a{color:var(--ink)}h1{font-size:2rem;margin:0 0 4px}h2{margin:48px 0 8px;font-size:1.3rem;border-top:1px solid var(--line);padding-top:24px}h3{margin:28px 0 8px}h3 small,.muted,.state{color:var(--mute);font-weight:400}
.lede{color:var(--mute);margin:0 0 16px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}.card b{display:block;font-size:1.8rem;line-height:1.1}.card span{color:var(--mute);font-size:.85rem}
.bar{display:flex;height:22px;border-radius:6px;overflow:hidden;margin:12px 0;background:var(--line)}.bar i{display:block}
.legend{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:.9rem}.legend span:before{content:"";display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:var(--c)}
table{border-collapse:collapse;width:100%;font-size:.9rem;margin-top:12px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
.steps,.games{list-style:none;padding:0;margin:0}.steps li{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}.steps p,.games p{margin:2px 0}.tick{color:var(--mute);width:1.2em}.done .tick{color:var(--full)}.done b{color:var(--mute)}
.ladder{padding-left:1.4em;margin:8px 0}.ladder li{padding:4px 0}.ladder b{font-size:1.2rem;margin-right:6px}.ladder small{color:var(--mute)}
.wide{overflow-x:auto}.games li{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:10px}footer{margin-top:56px;color:var(--mute);font-size:.85rem}
</style></head><body><main>
<h1>Kiln: progress</h1>
<p class="lede">An engine built for AI agents, measured against Godot 4 and Unity 6 row by row. Everything below is generated from files in <a href="${gh}">the repository</a>; nothing is typed by hand.</p>

<h2 id="kpi">Key numbers</h2>
<div class="cards">${kpi}</div>
${ttvgTable}

<h2>Outside the project</h2>
<p class="lede">The measure that counts: do people who are not the author use it, find bugs, send changes and publish games.</p>
<div class="cards">${outside}</div>
${lad}
<p class="muted">Stars ${k?.stars ?? 0} · forks ${k?.forks ?? 0} · <a href="${gh}/issues?q=is%3Aopen+label%3A%22good+first+issue%22">good first issues</a> · <a href="${gh}/blob/main/CONTRIBUTING.md">how to contribute</a></p>

<h2>Games made with Kiln</h2>
${gallery}

<h2>Scoreboard</h2>
<p class="lede">${c.rows} features counted on ${esc(c.date)}. A row counts as <b>gated</b> only when a check in CI fails if it breaks. <a href="${gh}/blob/main/docs/PARITY.md">The full table</a>.</p>
<div class="bar" role="img" aria-label="${bar.map(([, n, l]) => `${n} ${l}`).join(', ')}">${bar.map(([key, n]) => `<i style="width:${pct(n)};background:var(--${key})"></i>`).join('')}</div>
<div class="legend">${bar.map(([key, n, l]) => `<span style="--c:var(--${key})">${n} ${l}</span>`).join('')}${other > 0 ? `<span style="--c:var(--line)">${other} a number, not a status</span>` : ''}</div>
<table><thead><tr><th>Edition</th><th>Full</th><th>Part</th><th>Works</th><th>None</th><th>Rows</th></tr></thead><tbody>${edRows}</tbody></table>

<h2>Roadmap</h2>
${ph}
<p class="muted"><a href="${gh}/blob/main/ROADMAP.md">ROADMAP.md</a> has the done-when condition of every step.</p>

<footer>Built ${esc(input.generated)} by <code>scripts/progress.ts</code>${k && !k.error ? `; outside numbers read ${esc(k.generated)}` : ''}. Numbers about people come from the GitHub API and are not estimated.</footer>
</main></body></html>
`;
}

function main(): void {
  const args = process.argv.slice(2);
  const arg = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const counts = parityCounts(readFileSync(root + 'docs/PARITY.md', 'utf8'));
  const phases = roadmapPhases(readFileSync(root + 'ROADMAP.md', 'utf8'));
  const cfile = arg('--community');
  const community: Community | null = cfile ? JSON.parse(readFileSync(cfile, 'utf8')) : null;
  const { entries, problems } = loadEntries(root);
  for (const p of problems) console.error(`gallery: skipped ${p}`);
  const html = render({ counts, phases, community, games: entries, generated: new Date().toISOString().slice(0, 10), ttvg: ttvgKpi() });
  const out = arg('--out') ?? root + 'site/progress/index.html';
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`wrote ${out}: ${counts.rows} rows, ${phases.reduce((n, p) => n + p.steps.length, 0)} steps, ${entries.length} games`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
